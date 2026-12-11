/* Synthetic scope tests: real GstVideoFrame map/unmap and real VideoMeta;
 * only caller origin and GL-memory classification are mocked. No GPU use.
 */
#define OO_TEST 1
#define OO_PUBLIC_MAP oo_interposed_map
#include "opaque-ocean.c"
#include <sys/wait.h>

static bool test_webkit = true, test_gl = true, test_failure;
static GstGLTextureTarget test_target = GST_GL_TEXTURE_TARGET_EXTERNAL_OES;
static GstVideoFrame test_original_frame;
static bool test_capture = true;
static int test_incoming_errno;

static gboolean oo_test_real_map(GstVideoFrame *frame, const GstVideoInfo *info,
                                GstBuffer *buffer, GstMapFlags flags)
{
    if (test_capture)
        test_incoming_errno = errno;
    if (test_failure) {
        errno = EIO;
        return FALSE;
    }
    gboolean result = gst_video_frame_map(frame, info, buffer,
        (GstMapFlags)(flags & ~GST_MAP_GL));
    if (result && test_capture)
        test_original_frame = *frame;
    errno = EAGAIN;
    return result;
}
static bool oo_test_caller_is_webkit(void *address) { (void)address; return test_webkit; }
static bool oo_test_is_gl_memory(GstMemory *memory) { return memory && test_gl; }
static GstGLTextureTarget oo_test_texture_target(GstMemory *memory) { (void)memory; return test_target; }

#define CHECK(x) do { if (!(x)) { fprintf(stderr, "FAIL line %d: %s\n", __LINE__, #x); exit(1); } } while (0)

static GstBuffer *make_buffer(GstVideoInfo *info, bool meta)
{
    gst_video_info_set_format(info, GST_VIDEO_FORMAT_RGBA, 1080, 1920);
    info->fps_n = 24;
    info->fps_d = 1;
    GstBuffer *buffer = gst_buffer_new_allocate(NULL, info->size, NULL);
    CHECK(buffer);
    if (meta)
        CHECK(gst_buffer_add_video_meta(buffer, GST_VIDEO_FRAME_FLAG_NONE,
            GST_VIDEO_FORMAT_RGBA, 1080, 1920));
    return buffer;
}

static void check_mapping(GstVideoInfo *info, GstBuffer *buffer, GstMapFlags flags,
                          bool expected_match, bool expected_change)
{
    GstVideoFrame frame = {0};
    GstVideoInfo original_info = *info;
    GstVideoFormatInfo original_finfo = *gst_video_format_get_info(GST_VIDEO_FORMAT_RGBA);
    int refs = GST_MINI_OBJECT_REFCOUNT_VALUE(buffer);
    errno = EDOM;
    gboolean result = oo_interposed_map(&frame, info, buffer, flags);
    CHECK(test_incoming_errno == EDOM);
    CHECK(errno == (test_failure ? EIO : EAGAIN));
    CHECK(result == !test_failure);
    CHECK(memcmp(info, &original_info, sizeof *info) == 0);
    CHECK(memcmp(gst_video_format_get_info(GST_VIDEO_FORMAT_RGBA), &original_finfo, sizeof original_finfo) == 0);
    CHECK(atomic_load(&oo_matches) == (expected_match ? 1u : 0u));
    CHECK(atomic_load(&oo_changes) == (expected_change ? 1u : 0u));
    if (result) {
        const GstVideoFormatInfo *finfo = frame.info.finfo;
        if (expected_change) {
            GstVideoFormatInfo cloned = *finfo;
            CHECK(finfo != gst_video_format_get_info(GST_VIDEO_FORMAT_RGBA));
            CHECK(!(cloned.flags & GST_VIDEO_FORMAT_FLAG_ALPHA));
            cloned.flags = (GstVideoFormatFlags)(cloned.flags | GST_VIDEO_FORMAT_FLAG_ALPHA);
            CHECK(memcmp(&cloned, &original_finfo, sizeof cloned) == 0);
        } else
            CHECK(finfo == test_original_frame.info.finfo);
        frame.info.finfo = test_original_frame.info.finfo;
        CHECK(memcmp(&frame, &test_original_frame, sizeof frame) == 0);
        frame.info.finfo = finfo;
        CHECK(GST_MINI_OBJECT_REFCOUNT_VALUE(buffer) == refs + 1);
        gst_video_frame_unmap(&frame);
    }
    CHECK(GST_MINI_OBJECT_REFCOUNT_VALUE(buffer) == refs);
}

static void run_profile_case(int which)
{
    GstVideoInfo info;
    GstBuffer *buffer = make_buffer(&info, which != 1);
    GstMapFlags flags = (GstMapFlags)(GST_MAP_READ | GST_MAP_GL);
    bool expected_match = true, expected_change = true;
    if (which == 0 || which == 1) { /* enabled, with and without VideoMeta */ }
    else if (which == 2) { unsetenv("MIRROR_OPAQUE_OCEAN"); expected_change = false; }
    else if (which == 3) { setenv("MIRROR_OPAQUE_OCEAN", "true", 1); expected_change = false; }
    else if (which == 4) { test_webkit = false; expected_match = false; }
    else if (which == 5) { flags = GST_MAP_READ; expected_match = false; }
    else if (which == 6) { flags = (GstMapFlags)(GST_MAP_READ | GST_MAP_WRITE | GST_MAP_GL); expected_match = false; }
    else if (which == 7) { info.fps_n = 30; expected_match = false; }
    else if (which == 8) { info.fps_n = 0; }
    else if (which == 9) { info.fps_n = 48; info.fps_d = 2; }
    else if (which == 10) { info.fps_d = 0; expected_match = false; }
    else if (which == 11) { test_gl = false; expected_match = false; }
    else if (which == 12) { test_target = GST_GL_TEXTURE_TARGET_2D; expected_match = false; }
    else if (which == 13) { test_target = GST_GL_TEXTURE_TARGET_RECTANGLE; expected_match = false; }
    else if (which == 14) { test_failure = true; expected_match = false; }
    else if (which == 15) { info.width = 1000; expected_match = false; }
    else if (which == 16) { info.height = 1800; expected_match = false; }
    else if (which == 17) {
        gst_buffer_unref(buffer);
        gst_video_info_set_format(&info, GST_VIDEO_FORMAT_RGBx, 1080, 1920);
        info.fps_n = 24; info.fps_d = 1;
        buffer = gst_buffer_new_allocate(NULL, info.size, NULL);
        expected_match = false;
    } else if (which == 18) {
        /* Preserve two blocks while mapping through real VideoMeta. */
        gst_buffer_append_memory(buffer, gst_allocator_alloc(NULL, 16, NULL));
        expected_match = false;
    }
    expected_change = expected_change && expected_match;
    check_mapping(&info, buffer, flags, expected_match, expected_change);
    gst_buffer_unref(buffer);
}

struct ThreadInput { GstVideoInfo *info; GstBuffer *buffer; pthread_barrier_t *barrier; };
static void *thread_map(void *data)
{
    struct ThreadInput *input = data;
    pthread_barrier_wait(input->barrier);
    for (unsigned i = 0; i < 32; ++i) {
        GstVideoFrame frame = {0};
        errno = ERANGE;
        CHECK(oo_interposed_map(&frame, input->info, input->buffer,
            (GstMapFlags)(GST_MAP_READ | GST_MAP_GL)));
        CHECK(errno == EAGAIN);
        CHECK(frame.info.finfo == &oo_opaque_rgba);
        CHECK(!GST_VIDEO_INFO_HAS_ALPHA(&frame.info));
        gst_video_frame_unmap(&frame);
    }
    return NULL;
}

static void run_threads(void)
{
    GstVideoInfo info;
    GstBuffer *buffer = make_buffer(&info, true);
    test_capture = false;
    pthread_t threads[12];
    pthread_barrier_t barrier;
    CHECK(pthread_barrier_init(&barrier, NULL, 12) == 0);
    struct ThreadInput input = { &info, buffer, &barrier };
    for (unsigned i = 0; i < 12; ++i)
        CHECK(pthread_create(&threads[i], NULL, thread_map, &input) == 0);
    for (unsigned i = 0; i < 12; ++i)
        CHECK(pthread_join(threads[i], NULL) == 0);
    CHECK(atomic_load(&oo_matches) == 384);
    CHECK(atomic_load(&oo_changes) == 384);
    CHECK(GST_VIDEO_INFO_HAS_ALPHA(&info));
    CHECK(GST_MINI_OBJECT_REFCOUNT_VALUE(buffer) == 1);
    pthread_barrier_destroy(&barrier);
    gst_buffer_unref(buffer);
    /* Exactly one startup line plus the first three matches; no per-frame logs. */
    char path[128];
    snprintf(path, sizeof path, "/tmp/mirror-opaque-ocean-v1-%ld.log", (long)getpid());
    FILE *file = fopen(path, "r");
    CHECK(file);
    unsigned lines = 0;
    int ch;
    while ((ch = fgetc(file)) != EOF) if (ch == '\n') ++lines;
    fclose(file);
    CHECK(lines == 4);
}

int main(int argc, char **argv)
{
    gst_init(&argc, &argv);
    CHECK(oo_is_webkit_name("/usr/lib/aarch64-linux-gnu/libwebkit2gtk-4.1.so.0.19.9"));
    CHECK(oo_is_webkit_name("libwebkit2gtk-4.1.so"));
    CHECK(!oo_is_webkit_name("libwebkit2gtk-4.1.so-impostor"));
    CHECK(!oo_is_webkit_name("/tmp/libgstgl-1.0.so"));
    CHECK(!oo_is_webkit_name(NULL));
    for (int test = 0; test < 20; ++test) {
        pid_t child = fork();
        CHECK(child >= 0);
        if (!child) {
            setenv("MIRROR_OPAQUE_OCEAN", "1", 1);
            if (test == 19) run_threads(); else run_profile_case(test);
            char path[128];
            snprintf(path, sizeof path, "/tmp/mirror-opaque-ocean-v1-%ld.log", (long)getpid());
            unlink(path);
            _exit(0);
        }
        int status;
        CHECK(waitpid(child, &status, 0) == child);
        if (!WIFEXITED(status) || WEXITSTATUS(status)) {
            fprintf(stderr, "FAILED test case %d\n", test);
            return 1;
        }
    }
    puts("PASS: 20 isolated cases; scope, metadata, ownership, errno, audit default, concurrent clone, bounded logging");
    return 0;
}
