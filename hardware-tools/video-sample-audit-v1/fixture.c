#define _GNU_SOURCE
/* Real GstSample/Caps/Buffer/Memory, fake pulling only: no decoding, GL, or maps. */
#include <dlfcn.h>
#include <errno.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <time.h>
#include <unistd.h>

extern void fixture_set_sample(void *sample);
extern unsigned fixture_failures(void);

static void *(*pull_sample)(void *), *(*pull_preroll)(void *);
static void (*init)(int *, char ***);
static void *(*element_make)(const char *, const char *);
static void *(*caps_parse)(const char *);
static void *(*buffer_new)(void);
static void *(*buffer_allocate)(void *, size_t, const void *);
static void *(*allocator_allocate)(void *, size_t, const void *);
static void (*buffer_append)(void *, void *);
static void *(*dmabuf_allocator_new)(void);
static void *(*dmabuf_allocate)(void *, int, size_t);
static void *(*sample_new)(void *, void *, const void *, void *);
static void (*mini_unref)(void *);
static void (*object_unref)(void *);
static void (*weak_ref)(void *, void (*)(void *, void *), void *);
static atomic_uint finalized;
static atomic_uint test_failures;

static void require(bool ok, const char *message)
{
    if (!ok) {
        fprintf(stderr, "fixture failed: %s\n", message);
        exit(1);
    }
}

static void *symbol(const char *name)
{
    void *result = dlsym(RTLD_DEFAULT, name);
    require(result != NULL, name);
    return result;
}

static void open_runtime(const char *name)
{
    require(dlopen(name, RTLD_NOW | RTLD_GLOBAL) != NULL, name);
}

static void finalized_callback(void *data, void *object)
{
    (void)data; (void)object;
    atomic_fetch_add(&finalized, 1);
}

static void pause_ms(unsigned ms)
{
    struct timespec duration = { .tv_sec = ms / 1000, .tv_nsec = (long)(ms % 1000) * 1000000L };
    while (nanosleep(&duration, &duration) < 0 && errno == EINTR) { }
}

static void *make_sample(bool dma, bool empty, bool large)
{
    void *buffer = NULL, *caps = NULL;
    if (!empty) {
        /* Deliberately identical DMA-BUF caps for system and DMA memory: inspect actual memory. */
        const char *base = "video/x-raw(memory:DMABuf),format=DMA_DRM,drm-format=NV12,width=16,height=4,framerate=24/1";
        char *description = NULL;
        if (large) {
            description = calloc(1, 7000);
            require(description != NULL, "large caps allocation");
            size_t prefix = (size_t)snprintf(description, 7000, "%s,note=(string)\"", base);
            memset(description + prefix, 'A', 5000);
            description[prefix + 5000] = '"';
        }
        caps = caps_parse(description ? description : base);
        free(description);
        require(caps != NULL, "real caps parse");
        if (dma) {
            void *allocator = dmabuf_allocator_new();
            require(allocator != NULL, "DMA-BUF allocator");
            int fd = memfd_create("sample-audit-fixture", MFD_CLOEXEC);
            require(fd >= 0 && ftruncate(fd, 4096) == 0, "descriptor allocation");
            void *memory = dmabuf_allocate(allocator, fd, 4096);
            require(memory != NULL, "DMA-BUF memory wrapper");
            buffer = buffer_new();
            buffer_append(buffer, memory); /* transfer full; allocator owns fd; never mapped */
            object_unref(allocator);
        } else if (large) {
            buffer = buffer_new();
            for (unsigned i = 0; i < 12; ++i) {
                void *memory = allocator_allocate(NULL, 96, NULL);
                require(memory != NULL, "system memory block");
                buffer_append(buffer, memory);
            }
        } else
            buffer = buffer_allocate(NULL, 96, NULL);
        require(buffer != NULL, "real buffer allocation");
    }
    void *sample = sample_new(buffer, caps, NULL, NULL);
    require(sample != NULL, "real GstSample");
    if (buffer) mini_unref(buffer);
    if (caps) mini_unref(caps);
    weak_ref(sample, finalized_callback, NULL);
    return sample;
}

static void check_pull(void *sink, void *expected, bool preroll)
{
    errno = EDOM;
    void *actual = (preroll ? pull_preroll : pull_sample)(sink);
    int result_errno = errno;
    if (actual != expected || result_errno != (preroll ? ENOMSG : EAGAIN))
        atomic_fetch_add(&test_failures, 1);
    if (actual)
        mini_unref(actual); /* release exactly the returned reference */
}

static void check_case(void *sink, bool dma, bool empty, bool large, bool preroll)
{
    unsigned before = atomic_load(&finalized);
    void *sample = make_sample(dma, empty, large);
    fixture_set_sample(sample);
    check_pull(sink, sample, preroll);
    require(atomic_load(&finalized) == before, "caller-owned base reference preserved");
    fixture_set_sample(NULL);
    mini_unref(sample);
    require(atomic_load(&finalized) == before + 1, "no observation reference leak");
}

struct Worker { void *sink; void *sample; };
static void *worker(void *argument)
{
    struct Worker *value = argument;
    for (unsigned i = 0; i < 24; ++i) {
        check_pull(value->sink, value->sample, false);
        pause_ms(2);
    }
    return NULL;
}

int main(int argc, char **argv)
{
    open_runtime("libgstreamer-1.0.so.0");
    open_runtime("libgstapp-1.0.so.0");
    open_runtime("libgstallocators-1.0.so.0");
    init = (void (*)(int *, char ***))symbol("gst_init");
    element_make = (void *(*)(const char *, const char *))symbol("gst_element_factory_make");
    caps_parse = (void *(*)(const char *))symbol("gst_caps_from_string");
    buffer_new = (void *(*)(void))symbol("gst_buffer_new");
    buffer_allocate = (void *(*)(void *, size_t, const void *))symbol("gst_buffer_new_allocate");
    allocator_allocate = (void *(*)(void *, size_t, const void *))symbol("gst_allocator_alloc");
    buffer_append = (void (*)(void *, void *))symbol("gst_buffer_append_memory");
    dmabuf_allocator_new = (void *(*)(void))symbol("gst_dmabuf_allocator_new");
    dmabuf_allocate = (void *(*)(void *, int, size_t))symbol("gst_dmabuf_allocator_alloc");
    sample_new = (void *(*)(void *, void *, const void *, void *))symbol("gst_sample_new");
    mini_unref = (void (*)(void *))symbol("gst_mini_object_unref");
    object_unref = (void (*)(void *))symbol("gst_object_unref");
    weak_ref = (void (*)(void *, void (*)(void *, void *), void *))symbol("gst_mini_object_weak_ref");
    pull_sample = (void *(*)(void *))symbol("gst_app_sink_pull_sample");
    pull_preroll = (void *(*)(void *))symbol("gst_app_sink_pull_preroll");
    init(NULL, NULL);
    void *sink = element_make("appsink", "webkit-gl-video-appsink-0");
    void *foreign = element_make("appsink", "foreign-sink");
    require(sink && foreign, "real appsinks");
    fixture_set_sample(NULL);
    check_pull(sink, NULL, false);
    check_pull(sink, NULL, true);
    check_case(foreign, false, false, false, false);
    check_case(sink, false, false, false, true);
    check_case(sink, false, false, false, false);
    if (argc > 1 && strcmp(argv[1], "deadline") == 0) {
        pause_ms(1100);
        check_case(sink, true, false, false, false);
    } else {
        pause_ms(3);
        check_case(sink, true, false, false, false);
        pause_ms(3);
        check_case(sink, false, true, false, false);
        pause_ms(3);
        check_case(sink, false, false, true, false);
        pause_ms(3);
        void *sample = make_sample(false, false, false);
        unsigned before = atomic_load(&finalized);
        fixture_set_sample(sample);
        struct Worker argument = { .sink = sink, .sample = sample };
        pthread_t threads[4];
        for (unsigned i = 0; i < 4; ++i)
            require(pthread_create(&threads[i], NULL, worker, &argument) == 0, "start worker");
        for (unsigned i = 0; i < 4; ++i)
            require(pthread_join(threads[i], NULL) == 0, "join worker");
        require(atomic_load(&finalized) == before, "concurrent caller ownership");
        fixture_set_sample(NULL);
        mini_unref(sample);
        require(atomic_load(&finalized) == before + 1, "concurrent references released");
    }
    object_unref(foreign);
    object_unref(sink);
    require(!fixture_failures(), "incoming errno preserved at next pull provider");
    require(!atomic_load(&test_failures), "return pointer and post-call errno preserved");
    puts("PASS: real GstSample fixtures preserve pointer, errno, ownership, and concurrent release");
    return 0;
}
