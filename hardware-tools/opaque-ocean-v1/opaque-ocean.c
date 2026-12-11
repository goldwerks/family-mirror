/* Diagnostic for this mirror's known opaque NV12-derived Ocean video only.
 * Default: audit. MIRROR_OPAQUE_OCEAN=1 enables the narrowly scoped metadata
 * substitution. Never use this for arbitrary RGBA video. No GL calls/state.
 */
#define _GNU_SOURCE
#include <gst/gst.h>
#include <gst/video/video.h>
#include <gst/gl/gl.h>
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#ifndef OO_PUBLIC_MAP
#define OO_PUBLIC_MAP gst_video_frame_map
#endif

typedef gboolean (*MapFunction)(GstVideoFrame *, const GstVideoInfo *, GstBuffer *, GstMapFlags);
static MapFunction oo_real_map;
static pthread_once_t oo_resolve_once = PTHREAD_ONCE_INIT;
static pthread_once_t oo_options_once = PTHREAD_ONCE_INIT;
static pthread_once_t oo_clone_once = PTHREAD_ONCE_INIT;
static GstVideoFormatInfo oo_opaque_rgba;
static bool oo_enabled;
static _Atomic unsigned long long oo_calls, oo_matches, oo_changes, oo_failures;
static _Atomic unsigned long long oo_excluded_caller, oo_excluded_profile, oo_excluded_memory;

static void oo_write_log(const char *line)
{
    int saved = errno;
    char path[128];
    snprintf(path, sizeof path, "/tmp/mirror-opaque-ocean-v1-%ld.log", (long)getpid());
    int fd = open(path, O_WRONLY | O_APPEND | O_CREAT | O_CLOEXEC | O_NOFOLLOW, 0644);
    if (fd >= 0) {
        size_t count = strlen(line);
        while (count) {
            ssize_t written = write(fd, line, count);
            if (written < 0 && errno == EINTR)
                continue;
            if (written <= 0)
                break;
            line += written;
            count -= (size_t)written;
        }
        close(fd);
    }
    errno = saved;
}

static void oo_initialize_options(void)
{
    const char *value = getenv("MIRROR_OPAQUE_OCEAN");
    oo_enabled = value && strcmp(value, "1") == 0;
    oo_write_log(oo_enabled ? "opaque-ocean-v1 mode=enabled scope=known-opaque-Ocean-only\n"
                            : "opaque-ocean-v1 mode=audit scope=known-opaque-Ocean-only\n");
}

static bool oo_is_webkit_name(const char *path)
{
    if (!path)
        return false;
    const char *base = strrchr(path, '/');
    base = base ? base + 1 : path;
    const char *prefixes[] = { "libwebkit2gtk-4.1.so", "libwebkit2gtk-4.0.so" };
    for (size_t i = 0; i < sizeof prefixes / sizeof prefixes[0]; ++i) {
        size_t n = strlen(prefixes[i]);
        if (strncmp(base, prefixes[i], n) == 0 && (base[n] == '\0' || base[n] == '.'))
            return true;
    }
    return false;
}

#ifdef OO_TEST
static gboolean oo_test_real_map(GstVideoFrame *, const GstVideoInfo *, GstBuffer *, GstMapFlags);
static bool oo_test_caller_is_webkit(void *);
static bool oo_test_is_gl_memory(GstMemory *);
static GstGLTextureTarget oo_test_texture_target(GstMemory *);
#endif

static void oo_resolve_real(void)
{
#ifdef OO_TEST
    oo_real_map = oo_test_real_map;
#else
    void *symbol = dlsym(RTLD_NEXT, "gst_video_frame_map");
    _Static_assert(sizeof symbol == sizeof oo_real_map, "POSIX function pointer size");
    memcpy(&oo_real_map, &symbol, sizeof oo_real_map);
#endif
}

static bool oo_caller_is_webkit(void *address)
{
#ifdef OO_TEST
    return oo_test_caller_is_webkit(address);
#else
    Dl_info owner;
    return address && dladdr(address, &owner) && oo_is_webkit_name(owner.dli_fname);
#endif
}

static bool oo_is_external_gl_memory(GstBuffer *buffer)
{
    if (!buffer || gst_buffer_n_memory(buffer) != 1)
        return false;
    GstMemory *memory = gst_buffer_peek_memory(buffer, 0);
#ifdef OO_TEST
    return oo_test_is_gl_memory(memory)
        && oo_test_texture_target(memory) == GST_GL_TEXTURE_TARGET_EXTERNAL_OES;
#else
    return gst_is_gl_memory(memory)
        && gst_gl_memory_get_texture_target(GST_GL_MEMORY_CAST(memory)) == GST_GL_TEXTURE_TARGET_EXTERNAL_OES;
#endif
}

static bool oo_info_matches(const GstVideoInfo *info)
{
    if (!info || !info->finfo || GST_VIDEO_INFO_FORMAT(info) != GST_VIDEO_FORMAT_RGBA
        || info->width != 1080 || info->height != 1920 || info->finfo->n_planes != 1)
        return false;
    /* Zero numerator is unspecified; otherwise require exactly 24 fps. */
    return info->fps_d > 0 && (info->fps_n == 0
        || (int64_t)info->fps_n == 24 * (int64_t)info->fps_d);
}

static void oo_initialize_clone(void)
{
    oo_opaque_rgba = *gst_video_format_get_info(GST_VIDEO_FORMAT_RGBA);
    oo_opaque_rgba.flags = (GstVideoFormatFlags)(oo_opaque_rgba.flags & ~GST_VIDEO_FORMAT_FLAG_ALPHA);
    /* Published once; never written again. Lives for the process lifetime. */
}

gboolean OO_PUBLIC_MAP(GstVideoFrame *frame, const GstVideoInfo *info,
                       GstBuffer *buffer, GstMapFlags flags)
{
    int incoming_errno = errno;
    void *caller = __builtin_extract_return_addr(__builtin_return_address(0));
    pthread_once(&oo_resolve_once, oo_resolve_real);
    if (!oo_real_map) {
        errno = ENOSYS;
        return FALSE;
    }
    errno = incoming_errno;
    gboolean result = oo_real_map(frame, info, buffer, flags);
    int actual_errno = errno;
    atomic_fetch_add_explicit(&oo_calls, 1, memory_order_relaxed);
    pthread_once(&oo_options_once, oo_initialize_options);
    if (!result) {
        atomic_fetch_add_explicit(&oo_failures, 1, memory_order_relaxed);
        goto done;
    }
    if (!oo_caller_is_webkit(caller)) {
        atomic_fetch_add_explicit(&oo_excluded_caller, 1, memory_order_relaxed);
        goto done;
    }
    if (flags != (GstMapFlags)(GST_MAP_READ | GST_MAP_GL) || !oo_info_matches(info)
        || !oo_info_matches(&frame->info)
        || frame->info.finfo != gst_video_format_get_info(GST_VIDEO_FORMAT_RGBA)) {
        atomic_fetch_add_explicit(&oo_excluded_profile, 1, memory_order_relaxed);
        goto done;
    }
    if (!oo_is_external_gl_memory(buffer)) {
        atomic_fetch_add_explicit(&oo_excluded_memory, 1, memory_order_relaxed);
        goto done;
    }
    unsigned long long match = atomic_fetch_add_explicit(&oo_matches, 1, memory_order_relaxed) + 1;
    if (oo_enabled) {
        pthread_once(&oo_clone_once, oo_initialize_clone);
        frame->info.finfo = &oo_opaque_rgba;
        atomic_fetch_add_explicit(&oo_changes, 1, memory_order_relaxed);
    }
    if (match <= 3) {
        char line[192];
        snprintf(line, sizeof line, "match=%llu changed=%u width=1080 height=1920 format=RGBA fps=%d/%d target=external-oes\n",
            match, oo_enabled ? 1u : 0u, frame->info.fps_n, frame->info.fps_d);
        oo_write_log(line);
    }
done:
    errno = actual_errno;
    return result;
}

__attribute__((destructor)) static void oo_log_summary(void)
{
    if (!atomic_load_explicit(&oo_calls, memory_order_relaxed))
        return;
    char line[256];
    snprintf(line, sizeof line, "summary calls=%llu matches=%llu changes=%llu failed=%llu excluded-caller=%llu excluded-profile=%llu excluded-memory=%llu\n",
        atomic_load(&oo_calls), atomic_load(&oo_matches), atomic_load(&oo_changes), atomic_load(&oo_failures),
        atomic_load(&oo_excluded_caller), atomic_load(&oo_excluded_profile), atomic_load(&oo_excluded_memory));
    oo_write_log(line);
}
