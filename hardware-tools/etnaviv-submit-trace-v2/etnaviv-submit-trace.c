/* Process-local bounded diagnostic. No GPU waits, flushes, forced fences,
 * PMR attachments, or argument changes. V2 adds a bounded metadata-only
 * command-stream read after successful submissions; never logs raw words. */
#define _GNU_SOURCE
#include "trace-format.h"
#include "headers/etnaviv_drm.h"
#include <linux/sync_file.h>
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/syscall.h>
#include <sys/uio.h>
#include <time.h>
#include <unistd.h>
#include "packet-metadata.h"

_Static_assert(sizeof(struct drm_etnaviv_gem_submit) == 72, "Mesa 26 submit ABI");
_Static_assert(sizeof(struct sync_fence_info) == 80, "sync component ABI");
_Static_assert(sizeof(struct sync_file_info) == 56, "sync file ABI");
#ifndef ET_PUBLIC_COMMAND
#define ET_PUBLIC_COMMAND drmCommandWriteRead
#endif
typedef int (*EtCommandFunction)(int, unsigned long, void *, unsigned long);
static EtCommandFunction et_real_command;
static pthread_once_t et_resolver_once = PTHREAD_ONCE_INIT;
struct EtSlot { _Atomic unsigned ready; struct EtTraceRecord record; };
struct EtState {
    pid_t pid;
    unsigned capacity, flush_ms;
    uint64_t started_ns;
    _Atomic unsigned long long next, dropped;
    _Atomic bool stop, writer_started;
    _Atomic int io_error;
    pthread_t writer;
    pthread_mutex_t mutex;
    pthread_cond_t condition;
    char directory[384];
    struct EtSlot slots[];
};
static _Atomic(struct EtState *) et_state;

static uint64_t et_now_ns(void)
{
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC, &ts)) return 0;
    return (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
}
static unsigned et_option(const char *name, unsigned fallback, unsigned min, unsigned max)
{
    const char *value = getenv(name);
    if (!value || !*value) return fallback;
    char *end;
    errno = 0;
    unsigned long parsed = strtoul(value, &end, 10);
    return errno || *end || parsed < min || parsed > max ? fallback : (unsigned)parsed;
}
static bool et_write_all(int fd, const void *data, size_t size)
{
    const unsigned char *bytes = data;
    while (size) {
        ssize_t n = write(fd, bytes, size);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) return false;
        bytes += n;
        size -= (size_t)n;
    }
    return true;
}
static void *et_writer(void *argument)
{
    struct EtState *state = argument;
    char path[512];
    snprintf(path, sizeof path, "%s/mirror-etnaviv-submit-v2-%ld.bin", state->directory, (long)state->pid);
    int fd = open(path, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, 0644);
    if (fd < 0) { atomic_store(&state->io_error, errno); return NULL; }
    struct EtTraceHeader header = {
        .magic = {'E','T','N','A','S','V','2',0}, .version = ET_TRACE_VERSION,
        .header_size = sizeof header, .record_size = sizeof(struct EtTraceRecord),
        .component_size = sizeof(struct EtFenceComponent), .pid = (uint32_t)state->pid,
        .capacity = state->capacity, .flush_ms = state->flush_ms,
        .submit_abi_size = sizeof(struct drm_etnaviv_gem_submit), .started_ns = state->started_ns
    };
    if (!et_write_all(fd, &header, sizeof header)) goto error;
    unsigned written = 0;
    for (;;) {
        struct EtTraceRecord batch[32];
        unsigned count = 0;
        while (written + count < state->capacity && count < 32
            && atomic_load_explicit(&state->slots[written + count].ready, memory_order_acquire)) {
            batch[count] = state->slots[written + count].record;
            ++count;
        }
        if (count) {
            if (!et_write_all(fd, batch, count * sizeof batch[0])) goto error;
            written += count;
            continue;
        }
        header.reserved[0] = atomic_load(&state->dropped);
        header.reserved[1] = atomic_load(&state->next);
        if (pwrite(fd, &header, sizeof header, 0) != sizeof header) goto error;
        if (atomic_load(&state->stop)) break;
        struct timespec wake;
        clock_gettime(CLOCK_REALTIME, &wake);
        wake.tv_sec += state->flush_ms / 1000;
        wake.tv_nsec += (long)(state->flush_ms % 1000) * 1000000L;
        if (wake.tv_nsec >= 1000000000L) { ++wake.tv_sec; wake.tv_nsec -= 1000000000L; }
        pthread_mutex_lock(&state->mutex);
        if (!atomic_load(&state->stop)) pthread_cond_timedwait(&state->condition, &state->mutex, &wake);
        pthread_mutex_unlock(&state->mutex);
    }
    close(fd);
    return NULL;
error:
    atomic_store(&state->io_error, errno ? errno : EIO);
    close(fd);
    return NULL;
}

static struct EtState *et_get_state(void)
{
    pid_t pid = getpid();
    struct EtState *current = atomic_load_explicit(&et_state, memory_order_acquire);
    if (current && current->pid == pid) return current;
    unsigned capacity = et_option("MIRROR_ETNAVIV_TRACE_MAX_RECORDS", 8192, 16, 32768);
    struct EtState *fresh = calloc(1, sizeof *fresh + capacity * sizeof(struct EtSlot));
    if (!fresh) return NULL;
    fresh->pid = pid;
    fresh->capacity = capacity;
    fresh->flush_ms = et_option("MIRROR_ETNAVIV_TRACE_FLUSH_MS", 5000, 50, 60000);
    fresh->started_ns = et_now_ns();
    const char *directory = getenv("MIRROR_ETNAVIV_TRACE_DIR");
    if (!directory || !*directory) directory = "/tmp";
    if (strlen(directory) >= sizeof fresh->directory) { free(fresh); return NULL; }
    strcpy(fresh->directory, directory);
    pthread_mutex_init(&fresh->mutex, NULL);
    pthread_cond_init(&fresh->condition, NULL);
    if (!atomic_compare_exchange_strong_explicit(&et_state, &current, fresh,
        memory_order_acq_rel, memory_order_acquire)) {
        pthread_cond_destroy(&fresh->condition);
        pthread_mutex_destroy(&fresh->mutex);
        free(fresh);
        return current && current->pid == pid ? current : et_get_state();
    }
#ifndef ET_TEST_NO_WRITER
    int error = pthread_create(&fresh->writer, NULL, et_writer, fresh);
    if (error) atomic_store(&fresh->io_error, error);
    else atomic_store(&fresh->writer_started, true);
#endif
    return fresh;
}

#ifdef ET_TEST
static int et_test_real_command(int, unsigned long, void *, unsigned long);
static int et_test_sync_ioctl(int, struct sync_file_info *);
#endif
static void et_resolve_real(void)
{
#ifdef ET_TEST
    et_real_command = et_test_real_command;
#else
    void *symbol = dlsym(RTLD_NEXT, "drmCommandWriteRead");
    _Static_assert(sizeof symbol == sizeof et_real_command, "POSIX pointer ABI");
    memcpy(&et_real_command, &symbol, sizeof et_real_command);
#endif
}

static bool et_copy_submit(const void *pointer, struct drm_etnaviv_gem_submit *copy, int32_t *copy_errno)
{
    /* Safe even for an invalid caller pointer: do not turn a kernel EFAULT into
     * a tracing crash. If a sandbox denies this read, mark metadata unavailable. */
    struct iovec local = {copy, sizeof *copy};
    struct iovec remote = {(void *)pointer, sizeof *copy};
    errno = 0;
    ssize_t n = process_vm_readv(getpid(), &local, 1, &remote, 1, 0);
    *copy_errno = n == sizeof *copy ? 0 : (errno ? errno : EFAULT);
    return n == sizeof *copy;
}
static void et_fields(struct EtSubmitFields *out, const struct drm_etnaviv_gem_submit *in)
{
    out->fence = in->fence; out->pipe = in->pipe; out->exec_state = in->exec_state;
    out->nr_bos = in->nr_bos; out->nr_relocs = in->nr_relocs; out->stream_size = in->stream_size;
    out->flags = in->flags; out->nr_pmrs = in->nr_pmrs; out->fence_fd = in->fence_fd;
}
static int et_sync_ioctl(int fd, struct sync_file_info *info)
{
#ifdef ET_TEST
    return et_test_sync_ioctl(fd, info);
#else
    return ioctl(fd, SYNC_IOC_FILE_INFO, info);
#endif
}
static void et_snapshot(int fd, struct sync_file_info *info, struct EtSyncSnapshot *snapshot)
{
    snapshot->begin_ns = et_now_ns();
    errno = 0;
    snapshot->result = et_sync_ioctl(fd, info);
    snapshot->error = errno;
    snapshot->end_ns = et_now_ns();
    memcpy(snapshot->name, info->name, sizeof snapshot->name);
    snapshot->status = info->status; snapshot->flags = info->flags; snapshot->num_fences = info->num_fences;
}
static void et_query_fence(struct EtTraceRecord *record)
{
    struct sync_file_info info = {0};
    et_snapshot(record->output.fence_fd, &info, &record->initial_file);
    if (record->initial_file.result) return;
    if (info.num_fences > ET_TRACE_MAX_COMPONENTS) { record->query_skipped = 4; return; }
    if (!info.num_fences) return;
    struct sync_fence_info components[ET_TRACE_MAX_COMPONENTS] = {0};
    info.num_fences = ET_TRACE_MAX_COMPONENTS;
    info.sync_fence_info = (uintptr_t)components;
    et_snapshot(record->output.fence_fd, &info, &record->component_file);
    if (record->component_file.result || info.num_fences > ET_TRACE_MAX_COMPONENTS) return;
    record->component_count = info.num_fences;
    for (unsigned i = 0; i < record->component_count; ++i) {
        memcpy(record->components[i].obj_name, components[i].obj_name, 32);
        memcpy(record->components[i].driver_name, components[i].driver_name, 32);
        record->components[i].status = components[i].status;
        record->components[i].flags = components[i].flags;
        record->components[i].timestamp_ns = components[i].timestamp_ns;
    }
}

int ET_PUBLIC_COMMAND(int fd, unsigned long command, void *data, unsigned long size)
{
    int incoming_errno = errno;
    pthread_once(&et_resolver_once, et_resolve_real);
    if (!et_real_command) { errno = ENOSYS; return -1; }
    if (command != DRM_ETNAVIV_GEM_SUBMIT || size != sizeof(struct drm_etnaviv_gem_submit) || !data) {
        errno = incoming_errno;
        return et_real_command(fd, command, data, size);
    }
    uint64_t intercept_ns = et_now_ns();
    struct EtState *state = et_get_state();
    struct EtSlot *slot = NULL;
    if (state) {
        unsigned long long index = atomic_fetch_add(&state->next, 1);
        if (index < state->capacity) slot = &state->slots[index];
        else atomic_fetch_add(&state->dropped, 1);
        if (slot) slot->record.sequence = index;
    }
    if (!slot) { errno = incoming_errno; return et_real_command(fd, command, data, size); }
    struct EtTraceRecord *record = &slot->record;
    record->intercept_ns = intercept_ns;
    record->pid = (int32_t)getpid(); record->tid = (int32_t)syscall(SYS_gettid); record->drm_fd = fd;
    record->initial_file.result = record->component_file.result = -2;
    struct drm_etnaviv_gem_submit input = {0}, output = {0};
    if (et_copy_submit(data, &input, &record->input_copy_errno)) {
        record->valid_flags |= 1;
        et_fields(&record->input, &input);
    }
    record->entry_ns = et_now_ns();
    errno = incoming_errno;
    int result = et_real_command(fd, command, data, size);
    int actual_errno = errno;
    record->exit_ns = et_now_ns();
    record->result = result; record->result_errno = actual_errno;
    if (et_copy_submit(data, &output, &record->output_copy_errno)) {
        record->valid_flags |= 2;
        et_fields(&record->output, &output);
    }
    if (result) record->query_skipped = 2;
    else if (!(record->valid_flags & 2)) record->query_skipped = 3;
    else if (!(output.flags & ETNA_SUBMIT_FENCE_FD_OUT) || output.fence_fd < 0) record->query_skipped = 1;
    else et_query_fence(record);
    if (!result && record->valid_flags == 3) {
        struct EtPacketMetadata *metadata = &record->packet_metadata;
        metadata->stream_bytes = input.stream_size;
        if (input.stream != output.stream || input.stream_size != output.stream_size)
            metadata->status = 6;
        else {
            et_capture_packet_metadata(input.stream, input.stream_size, metadata);
            record->command_counts_available = metadata->status == 1;
        }
    }
    atomic_store_explicit(&slot->ready, 1, memory_order_release);
    errno = actual_errno;
    return result;
}

__attribute__((destructor)) static void et_stop_writer(void)
{
    int saved = errno;
    struct EtState *state = atomic_load(&et_state);
    if (state && state->pid == getpid() && atomic_load(&state->writer_started)) {
        pthread_mutex_lock(&state->mutex);
        atomic_store(&state->stop, true);
        pthread_cond_signal(&state->condition);
        pthread_mutex_unlock(&state->mutex);
        pthread_join(state->writer, NULL);
        atomic_store(&state->writer_started, false);
    }
    errno = saved;
}
