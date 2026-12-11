# Isolated decoder allocation metadata candidate v1

Source archive of the isolated VideoMeta helper. It was subsequently activated
by the device controller and cleared the decoder's VideoMeta negotiation error.
This repository contains source only and does not activate any service or
browser change. See the [current verification summary](../README.md).

Prepare and build on Linux ARM64:

    python3 ../prepare.py meta-probe-v1
    sh build.sh
    LD_PRELOAD="$PWD/libmirror-meta-probe-v1.so" ./test_meta_probe_v1

Recorded device library SHA256:
`28003752eda31809d7f718aad744994163430f1be9caa33a6da06d2e06e86a15`

The process-local LD_PRELOAD library wraps the public ABI:

    gboolean gst_pad_peer_query(GstPad *pad, GstQuery *query)

It resolves the original with RTLD_NEXT and forwards the same pad and query,
returning exactly the original result. Before forwarding, it adds
GST_VIDEO_META_API_TYPE only when all these conditions hold:

- Query is GST_QUERY_ALLOCATION.
- Pad is a source pad and the exact static `src` pad of its parent.
- Parent's actual factory is exactly `v4l2slh264dec`.
- Query is writable and does not already contain VideoMeta.

It never forces query success; changes no buffer, caps, allocator, pool, crop,
rank, state, decoder choice, or texture target. No broad GObject hooks are used.
It logs the first matching query and first actual metadata addition per process.
It preserves the caller's errno before forwarding; the original's errno is returned.
The small scope is intentional: metadata added before the downstream query can
still be altered by downstream elements, so playback validation is required.

This implements the decoder-src ALLOCATION metadata declaration demonstrated by
https://github.com/dongioia/webkit-vulkan-video-rk3588/blob/main/gstv4l2metabridge.c
without that plugin's decoder wrappers, rank changes, or crop mutation.
The hook is used instead of a factory-installed pad probe to avoid internal
factory symbol binding coverage gaps. It intercepts the exported call from
libgstvideo. A statically/internal-bound alternative call could bypass it;
the one-time match log identifies coverage during the real run.

Tests instantiate the actual installed v4l2slh264dec at NULL state, never decode
or create a playback pipeline. They verify add-once, nonwritable exclusion,
non-allocation exclusion, unrelated factory exclusion, sink exclusion, original
TRUE and FALSE return values, and exact forwarded query identity. A synthetic
peer is activated for query forwarding only. Decoder remains NULL throughout.
The original GStreamer function emits an expected warning for the deliberately
wrong-direction query; the test explicitly expects it.

Build uses only the two downloaded Debian development package headers extracted
under `headers/`; no package was installed. It links existing runtime DSOs.

    CFLAGS="-O2 -Wall -Wextra -Werror -I$PWD/headers/usr/include/gstreamer-1.0 $(pkg-config --cflags gobject-2.0)"
    LIBS="-Wl,-l:libgstreamer-1.0.so.0 -Wl,-l:libgstvideo-1.0.so.0 $(pkg-config --libs gobject-2.0) -ldl -pthread"
    cc $CFLAGS -fPIC -shared -o libmirror-meta-probe-v1.so meta_probe_v1.c $LIBS
    cc $CFLAGS -o test_meta_probe_v1 test_meta_probe_v1.c $LIBS
    LD_PRELOAD="$PWD/libmirror-meta-probe-v1.so" ./test_meta_probe_v1

Keep this library separate from the external-OES caps library for independent
A/B testing. No activation commands are executed by the build or test.
