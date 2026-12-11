#define _GNU_SOURCE
#include <gst/gst.h>
#include <gst/video/gstvideometa.h>
#include <dlfcn.h>
#include <errno.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef gboolean (*PeerQuery)(GstPad *, GstQuery *);
static PeerQuery original_peer_query;
static pthread_once_t resolve_once = PTHREAD_ONCE_INIT;
static atomic_flag reported_match = ATOMIC_FLAG_INIT;
static atomic_flag reported_add = ATOMIC_FLAG_INIT;

static void resolve_original(void)
{
    original_peer_query = (PeerQuery)dlsym(RTLD_NEXT, "gst_pad_peer_query");
    if (!original_peer_query) {
        fputs("[mirror-meta-probe-v1] cannot resolve gst_pad_peer_query; aborting\n", stderr);
        abort();
    }
}

static void maybe_add_video_meta(GstPad *pad, GstQuery *query)
{
    if (!pad || !query || GST_QUERY_TYPE(query) != GST_QUERY_ALLOCATION ||
        GST_PAD_DIRECTION(pad) != GST_PAD_SRC)
        return;
    GstElement *parent = gst_pad_get_parent_element(pad);
    if (!parent)
        return;
    GstElementFactory *factory = gst_element_get_factory(parent);
    gboolean matching = factory &&
        strcmp(gst_plugin_feature_get_name(GST_PLUGIN_FEATURE(factory)), "v4l2slh264dec") == 0;
    if (matching) {
        GstPad *src = gst_element_get_static_pad(parent, "src");
        matching = src == pad;
        if (src)
            gst_object_unref(src);
    }
    gst_object_unref(parent);
    if (!matching)
        return;
    if (!atomic_flag_test_and_set(&reported_match))
        fputs("[mirror-meta-probe-v1] matched actual v4l2slh264dec src ALLOCATION\n", stderr);
    if (gst_query_is_writable(query) &&
        !gst_query_find_allocation_meta(query, GST_VIDEO_META_API_TYPE, NULL)) {
        gst_query_add_allocation_meta(query, GST_VIDEO_META_API_TYPE, NULL);
        if (!atomic_flag_test_and_set(&reported_add))
            fputs("[mirror-meta-probe-v1] added missing VideoMeta; forwarding unchanged downstream query\n", stderr);
    }
}

gboolean gst_pad_peer_query(GstPad *pad, GstQuery *query)
{
    int saved_errno = errno;
    pthread_once(&resolve_once, resolve_original);
    maybe_add_video_meta(pad, query);
    errno = saved_errno;
    return original_peer_query(pad, query);
}
