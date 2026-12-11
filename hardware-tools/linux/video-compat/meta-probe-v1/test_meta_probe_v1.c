#include <gst/gst.h>
#include <gst/video/gstvideometa.h>
#include <assert.h>
#include <stdio.h>

static gboolean peer_result;
static unsigned peer_calls;
static GstQuery *expected_query;
static gboolean fake_peer_query(GstPad *pad, GstObject *parent, GstQuery *query)
{
    (void)pad; (void)parent;
    assert(query == expected_query);
    assert(gst_query_find_allocation_meta(query, GST_VIDEO_META_API_TYPE, NULL));
    peer_calls++;
    return peer_result;
}
static GstQuery *allocation(void)
{
    GstCaps *caps = gst_caps_from_string("video/x-raw(memory:DMABuf),format=DMA_DRM,width=1080,height=1920");
    GstQuery *query = gst_query_new_allocation(caps, TRUE);
    gst_caps_unref(caps);
    return query;
}
static void unchanged_shape(GstQuery *query)
{
    GstCaps *caps = NULL;
    gboolean need_pool = FALSE;
    gst_query_parse_allocation(query, &caps, &need_pool);
    assert(caps && need_pool);
    assert(gst_structure_get_value(gst_caps_get_structure(caps, 0), "width"));
    assert(gst_query_get_n_allocation_pools(query) == 0);
    assert(gst_query_get_n_allocation_params(query) == 0);
}
int main(int argc, char **argv)
{
    gst_init(&argc, &argv);
    GstElement *decoder = gst_element_factory_make("v4l2slh264dec", "actual-decoder-null-state");
    assert(decoder && GST_STATE(decoder) == GST_STATE_NULL);
    GstPad *src = gst_element_get_static_pad(decoder, "src");
    GstPad *sink = gst_element_get_static_pad(decoder, "sink");
    assert(src && sink);
    GstQuery *query = allocation();
    assert(!gst_pad_peer_query(src, query));
    assert(gst_query_get_n_allocation_metas(query) == 1);
    unchanged_shape(query);
    assert(!gst_pad_peer_query(src, query));
    assert(gst_query_get_n_allocation_metas(query) == 1);
    gst_query_unref(query);

    query = allocation();
    assert(gst_query_get_n_allocation_metas(query) == 0);
    gst_query_ref(query);
    assert(!gst_pad_peer_query(src, query));
    assert(gst_query_get_n_allocation_metas(query) == 0);
    gst_query_unref(query); gst_query_unref(query);

    query = gst_query_new_latency();
    assert(!gst_pad_peer_query(src, query));
    assert(GST_QUERY_TYPE(query) == GST_QUERY_LATENCY);
    gst_query_unref(query);

    GstElement *identity = gst_element_factory_make("identity", NULL);
    GstPad *other = gst_element_get_static_pad(identity, "src");
    query = allocation();
    assert(!gst_pad_peer_query(other, query));
    assert(gst_query_get_n_allocation_metas(query) == 0);
    gst_query_unref(query);

    query = allocation();
    g_test_expect_message("GStreamer", G_LOG_LEVEL_WARNING, "*wrong direction*");
    assert(!gst_pad_peer_query(sink, query));
    g_test_assert_expected_messages();
    assert(gst_query_get_n_allocation_metas(query) == 0);
    gst_query_unref(query);

    GstPad *peer = gst_pad_new("test-sink", GST_PAD_SINK);
    gst_pad_set_query_function(peer, fake_peer_query);
    assert(gst_pad_set_active(peer, TRUE));
    assert(gst_pad_link_full(src, peer, GST_PAD_LINK_CHECK_NOTHING) == GST_PAD_LINK_OK);
    for (unsigned i = 0; i < 2; ++i) {
        query = allocation();
        expected_query = query;
        peer_result = i != 0;
        assert(gst_pad_peer_query(src, query) == peer_result);
        assert(gst_query_get_n_allocation_metas(query) == 1);
        unchanged_shape(query);
        gst_query_unref(query);
    }
    assert(peer_calls == 2);
    assert(GST_STATE(decoder) == GST_STATE_NULL);
    gst_pad_unlink(src, peer);
    gst_pad_set_active(peer, FALSE);
    gst_object_unref(peer);
    gst_object_unref(other); gst_object_unref(identity);
    gst_object_unref(src); gst_object_unref(sink); gst_object_unref(decoder);
    puts("PASS: actual decoder src interception; add once; read-only/other-query/other-factory/sink untouched; original TRUE/FALSE and query identity preserved; decoder stayed NULL");
    return 0;
}
