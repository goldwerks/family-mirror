#define _GNU_SOURCE
/* Opaque public GStreamer APIs only. No private layouts, data maps, or GPU calls. */
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <pthread.h>
#include <stdarg.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <time.h>
#include <unistd.h>

typedef void *(*Pull)(void *);
typedef void *(*GetPointer)(void *);
typedef char *(*GetString)(const void *);
typedef unsigned (*MemoryCount)(void *);
typedef void *(*PeekMemory)(void *, unsigned);
typedef int (*MemoryPredicate)(void *);
typedef int (*MemoryType)(void *, const char *);
typedef size_t (*MemorySizes)(void *, size_t *, size_t *);
typedef void (*FreePointer)(void *);

static Pull real_sample, real_preroll;
static GetPointer sample_buffer, sample_caps;
static GetString caps_string, object_name;
static MemoryCount memory_count;
static PeekMemory peek_memory;
static MemoryPredicate is_dmabuf;
static MemoryType memory_is_type;
static MemorySizes memory_sizes;
static FreePointer free_pointer;
static pthread_once_t resolve_once = PTHREAD_ONCE_INIT;
static pthread_once_t init_once = PTHREAD_ONCE_INIT;
static pthread_mutex_t log_mutex = PTHREAD_MUTEX_INITIALIZER;
static atomic_bool finished;
static _Thread_local bool observing;
static int log_fd = -1;
static unsigned sample_limit = 14, seconds_limit = 180, interval_ms = 15000, recorded;
static uint64_t started_ns;
static atomic_uint_fast64_t next_sample_ns;
static atomic_bool preroll_recorded;
static size_t written_bytes;
static bool metadata_available;

#define CAPS_LIMIT 1024u
#define MEMORY_LIMIT 8u
#define LINE_LIMIT 16384u
#define FILE_LIMIT 32768u

static void *next_symbol(const char *name)
{
    void *result = dlsym(RTLD_NEXT, name);
    if (!result) {
        static const char message[] = "[video-sample-audit-v1] cannot forward a GStreamer pull symbol\n";
        (void)write(STDERR_FILENO, message, sizeof(message) - 1);
        abort(); /* Returning a made-up sample would violate the intercepted API. */
    }
    return result;
}

static void resolve_symbols(void)
{
    real_sample = (Pull)next_symbol("gst_app_sink_pull_sample");
    real_preroll = (Pull)next_symbol("gst_app_sink_pull_preroll");
    sample_buffer = (GetPointer)dlsym(RTLD_DEFAULT, "gst_sample_get_buffer");
    sample_caps = (GetPointer)dlsym(RTLD_DEFAULT, "gst_sample_get_caps");
    caps_string = (GetString)dlsym(RTLD_DEFAULT, "gst_caps_to_string");
    object_name = (GetString)dlsym(RTLD_DEFAULT, "gst_object_get_name");
    memory_count = (MemoryCount)dlsym(RTLD_DEFAULT, "gst_buffer_n_memory");
    peek_memory = (PeekMemory)dlsym(RTLD_DEFAULT, "gst_buffer_peek_memory");
    is_dmabuf = (MemoryPredicate)dlsym(RTLD_DEFAULT, "gst_is_dmabuf_memory");
    memory_is_type = (MemoryType)dlsym(RTLD_DEFAULT, "gst_memory_is_type");
    memory_sizes = (MemorySizes)dlsym(RTLD_DEFAULT, "gst_memory_get_sizes");
    free_pointer = (FreePointer)dlsym(RTLD_DEFAULT, "g_free");
    metadata_available = sample_buffer && sample_caps && caps_string && object_name &&
        memory_count && peek_memory && memory_is_type && memory_sizes && free_pointer;
}

static uint64_t monotonic_ns(void)
{
    struct timespec value;
    if (clock_gettime(CLOCK_MONOTONIC, &value) != 0)
        return 0;
    return (uint64_t)value.tv_sec * UINT64_C(1000000000) + (uint64_t)value.tv_nsec;
}

static unsigned bounded_env(const char *name, unsigned maximum)
{
    const char *value = getenv(name);
    if (!value || !*value)
        return maximum;
    errno = 0;
    char *end;
    unsigned long parsed = strtoul(value, &end, 10);
    if (errno || *end || !parsed || parsed > maximum)
        return maximum;
    return (unsigned)parsed;
}

static bool exact_process(void)
{
    char path[PATH_MAX];
    ssize_t length = readlink("/proc/self/exe", path, sizeof(path) - 1);
    if (length < 1 || (size_t)length >= sizeof(path) - 1)
        return false;
    path[length] = '\0';
    const char *base = strrchr(path, '/');
    return base && strcmp(base + 1, "WebKitWebProcess") == 0;
}

static bool write_all(const char *text, size_t length)
{
    if (length > FILE_LIMIT - written_bytes)
        return false;
    while (length) {
        ssize_t count = write(log_fd, text, length);
        if (count < 0 && errno == EINTR)
            continue;
        if (count <= 0)
            return false;
        text += count;
        length -= (size_t)count;
        written_bytes += (size_t)count;
    }
    return true;
}

static void finish_locked(void)
{
    atomic_store_explicit(&finished, true, memory_order_release);
    if (log_fd >= 0) {
        (void)close(log_fd);
        log_fd = -1;
    }
}

static void initialize(void)
{
    const char *enabled = getenv("MIRROR_VIDEO_SAMPLE_AUDIT");
    const char *directory = getenv("MIRROR_VIDEO_SAMPLE_AUDIT_DIR");
    if (!metadata_available || !enabled || strcmp(enabled, "1") || !exact_process() ||
        !directory || directory[0] != '/')
        goto disabled;

    int dir_fd = open(directory, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (dir_fd < 0)
        goto disabled;
    struct stat status;
    if (fstat(dir_fd, &status) != 0 || !S_ISDIR(status.st_mode) ||
        status.st_uid != geteuid() || (status.st_mode & 0777) != 0700) {
        (void)close(dir_fd);
        goto disabled;
    }
    started_ns = monotonic_ns();
    if (!started_ns) {
        (void)close(dir_fd);
        goto disabled;
    }
    sample_limit = bounded_env("MIRROR_VIDEO_SAMPLE_AUDIT_SAMPLES", 14);
    seconds_limit = bounded_env("MIRROR_VIDEO_SAMPLE_AUDIT_SECONDS", 180);
    interval_ms = bounded_env("MIRROR_VIDEO_SAMPLE_AUDIT_INTERVAL_MS", 15000);
    char filename[128];
    (void)snprintf(filename, sizeof(filename), "video-samples-%ld-%llu.jsonl",
        (long)getpid(), (unsigned long long)started_ns);
    log_fd = openat(dir_fd, filename,
        O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0600);
    (void)close(dir_fd);
    if (log_fd < 0)
        goto disabled;
    char header[512];
    int length = snprintf(header, sizeof(header),
        "{\"record\":\"header\",\"version\":1,\"pid\":%ld,\"max_samples\":%u,"
        "\"max_seconds\":%u,\"interval_ms\":%u,\"max_file_bytes\":%u,\"max_memory_blocks\":%u,\"caps_character_limit\":%u,"
        "\"allocator_name\":\"unavailable-opaque-api\",\"video_meta\":\"unavailable-opaque-api\"}\n",
        (long)getpid(), sample_limit, seconds_limit, interval_ms, FILE_LIMIT, MEMORY_LIMIT, CAPS_LIMIT);
    if (length < 0 || (size_t)length >= sizeof(header) || !write_all(header, (size_t)length))
        finish_locked();
    return;
disabled:
    atomic_store_explicit(&finished, true, memory_order_release);
}

struct Line { char text[LINE_LIMIT]; size_t length; bool failed; };

static void append(struct Line *line, const char *format, ...)
{
    if (line->failed)
        return;
    va_list arguments;
    va_start(arguments, format);
    int count = vsnprintf(line->text + line->length, sizeof(line->text) - line->length,
        format, arguments);
    va_end(arguments);
    if (count < 0 || (size_t)count >= sizeof(line->text) - line->length) {
        line->failed = true;
        return;
    }
    line->length += (size_t)count;
}

static void json_string(struct Line *line, const char *value, size_t maximum)
{
    if (!value) {
        append(line, "null");
        return;
    }
    append(line, "\"");
    for (size_t i = 0; i < maximum && value[i]; ++i) {
        unsigned char c = (unsigned char)value[i];
        if (c == '"' || c == '\\')
            append(line, "\\%c", c);
        else if (c < 0x20 || c >= 0x7f)
            append(line, "\\u%04x", c); /* ASCII-safe receipt, no invalid UTF-8 truncation. */
        else
            append(line, "%c", c);
    }
    append(line, "\"");
}

static bool matching_name(const char *name)
{
    static const char prefix[] = "webkit-gl-video-appsink-";
    if (!name || strncmp(name, prefix, sizeof(prefix) - 1))
        return false;
    const char *suffix = name + sizeof(prefix) - 1;
    if (!*suffix)
        return false;
    for (; *suffix; ++suffix)
        if (*suffix < '0' || *suffix > '9')
            return false;
    return true;
}

static void observe(void *sink, void *sample, bool preroll)
{
    if (!sample || !sink || observing || atomic_load_explicit(&finished, memory_order_acquire))
        return;
    observing = true;
    pthread_once(&init_once, initialize);
    if (atomic_load_explicit(&finished, memory_order_acquire))
        goto done;
    uint64_t now = monotonic_ns();
    bool expired = !now || now < started_ns || now - started_ns >= (uint64_t)seconds_limit * UINT64_C(1000000000);
    if (!expired && ((preroll && atomic_load_explicit(&preroll_recorded, memory_order_relaxed)) ||
        (!preroll && now < atomic_load_explicit(&next_sample_ns, memory_order_relaxed))))
        goto done;
    pthread_mutex_lock(&log_mutex);
    if (atomic_load_explicit(&finished, memory_order_acquire))
        goto unlock;
    now = monotonic_ns();
    if (!now || now < started_ns || now - started_ns >= (uint64_t)seconds_limit * UINT64_C(1000000000)) {
        finish_locked(); /* No receipt is written after the observation deadline. */
        goto unlock;
    }
    if ((preroll && atomic_load_explicit(&preroll_recorded, memory_order_relaxed)) ||
        (!preroll && now < atomic_load_explicit(&next_sample_ns, memory_order_relaxed)))
        goto unlock;
    char *name = object_name(sink);
    if (!matching_name(name)) {
        free_pointer(name);
        goto unlock;
    }
    struct Line line = { .length = 0, .failed = false };
    void *buffer = sample_buffer(sample);
    void *caps = sample_caps(sample);
    char *caps_text = caps ? caps_string(caps) : NULL;
    unsigned count = buffer ? memory_count(buffer) : 0;
    append(&line, "{\"record\":\"sample\",\"sequence\":%u,\"kind\":\"%s\",\"elapsed_ns\":%llu,\"sink\":",
        recorded + 1, preroll ? "preroll" : "sample", (unsigned long long)(now - started_ns));
    json_string(&line, name, 128);
    append(&line, ",\"caps\":");
    json_string(&line, caps_text, CAPS_LIMIT);
    append(&line, ",\"caps_truncated\":%s,\"buffer_present\":%s,\"memory_count\":%u,"
        "\"memory_list_truncated\":%s,\"memories\":[",
        caps_text && strnlen(caps_text, CAPS_LIMIT + 1) > CAPS_LIMIT ? "true" : "false",
        buffer ? "true" : "false", count, count > MEMORY_LIMIT ? "true" : "false");
    for (unsigned i = 0; i < count && i < MEMORY_LIMIT; ++i) {
        void *memory = peek_memory(buffer, i);
        size_t offset = 0, maximum = 0;
        size_t size = memory ? memory_sizes(memory, &offset, &maximum) : 0;
        append(&line, "%s{\"index\":%u,\"present\":%s,\"is_dmabuf\":",
            i ? "," : "", i, memory ? "true" : "false");
        if (memory && is_dmabuf)
            append(&line, "%s", is_dmabuf(memory) ? "true" : "false");
        else
            append(&line, "null");
        append(&line, ",\"known_types\":{\"DMABuf\":%s,\"GLMemory\":%s,\"SystemMemory\":%s},"
            "\"size\":%zu,\"offset\":%zu,\"maxsize\":%zu}",
            /* Allocator mem_type is lowercase; the caps feature is memory:DMABuf. */
            memory && memory_is_type(memory, "dmabuf") ? "true" : "false",
            memory && memory_is_type(memory, "GLMemory") ? "true" : "false",
            memory && memory_is_type(memory, "SystemMemory") ? "true" : "false",
            size, offset, maximum);
    }
    append(&line, "],\"allocator_name\":null,\"video_meta\":null}\n");
    free_pointer(caps_text);
    free_pointer(name);
    if (line.failed || !write_all(line.text, line.length)) {
        finish_locked();
        goto unlock;
    }
    ++recorded;
    if (preroll)
        atomic_store_explicit(&preroll_recorded, true, memory_order_relaxed);
    else
        atomic_store_explicit(&next_sample_ns, now + (uint64_t)interval_ms * UINT64_C(1000000), memory_order_relaxed);
    if (recorded >= sample_limit) {
        static const char stop[] = "{\"record\":\"stop\",\"reason\":\"sample-limit\"}\n";
        (void)write_all(stop, sizeof(stop) - 1);
        finish_locked();
    }
unlock:
    pthread_mutex_unlock(&log_mutex);
done:
    observing = false;
}

static void *forward_pull(void *sink, bool preroll)
{
    int incoming_errno = errno;
    pthread_once(&resolve_once, resolve_symbols);
    errno = incoming_errno;
    void *sample = (preroll ? real_preroll : real_sample)(sink);
    int outgoing_errno = errno;
    observe(sink, sample, preroll);
    errno = outgoing_errno;
    return sample;
}

void *gst_app_sink_pull_sample(void *sink) { return forward_pull(sink, false); }
void *gst_app_sink_pull_preroll(void *sink) { return forward_pull(sink, true); }

__attribute__((destructor)) static void close_receipt(void)
{
    pthread_mutex_lock(&log_mutex);
    finish_locked();
    pthread_mutex_unlock(&log_mutex);
}
