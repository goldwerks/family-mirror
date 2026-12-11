/* Exercise the production shared object's actual RTLD_NEXT and caller filter
 * in a disposable CPU-only process. Never connects to the browser or GPU. */
#define _GNU_SOURCE
#include <gst/gst.h>
#include <gst/video/video.h>
#include <dlfcn.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

int main(int argc, char **argv)
{
    gst_init(&argc, &argv);
    void *symbol = dlsym(RTLD_DEFAULT, "gst_video_frame_map");
    Dl_info owner;
    if (!symbol || !dladdr(symbol, &owner) || !strstr(owner.dli_fname, "libmirror-opaque-ocean-v1.so"))
        return 1;
    GstVideoInfo info;
    gst_video_info_set_format(&info, GST_VIDEO_FORMAT_RGBA, 1080, 1920);
    info.fps_n = 24;
    info.fps_d = 1;
    GstBuffer *buffer = gst_buffer_new_allocate(NULL, info.size, NULL);
    if (!buffer || !gst_buffer_add_video_meta(buffer, GST_VIDEO_FRAME_FLAG_NONE,
        GST_VIDEO_FORMAT_RGBA, 1080, 1920))
        return 2;
    GstVideoFrame frame = {0};
    if (!gst_video_frame_map(&frame, &info, buffer, GST_MAP_READ))
        return 3;
    if (frame.info.finfo != gst_video_format_get_info(GST_VIDEO_FORMAT_RGBA)
        || !GST_VIDEO_INFO_HAS_ALPHA(&frame.info))
        return 4;
    gst_video_frame_unmap(&frame);
    if (GST_MINI_OBJECT_REFCOUNT_VALUE(buffer) != 1)
        return 5;
    gst_buffer_unref(buffer);
    printf("PASS: production loader, RTLD_NEXT, and non-WebKit passthrough; pid=%ld\n", (long)getpid());
    return 0;
}
