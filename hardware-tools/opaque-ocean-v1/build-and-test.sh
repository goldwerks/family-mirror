#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ -n "${GST_HEADERS_ROOT:-}" ]; then
    multiarch=$(cc -dumpmachine)
    gst_flags="-I${GST_HEADERS_ROOT}/include/gstreamer-1.0 -I${GST_HEADERS_ROOT}/lib/${multiarch}/gstreamer-1.0/include $(pkg-config --cflags --libs glib-2.0 gobject-2.0) -l:libgstreamer-1.0.so.0 -l:libgstvideo-1.0.so.0 -l:libgstgl-1.0.so.0"
else
    gst_flags=$(pkg-config --cflags --libs gstreamer-video-1.0 gstreamer-gl-1.0)
fi
# shellcheck disable=SC2086
cc -std=c11 -O2 -Wall -Wextra -Werror -Wno-unused-function -fPIC -shared opaque-ocean.c -o libmirror-opaque-ocean-v1.so $gst_flags -ldl -pthread
# shellcheck disable=SC2086
cc -std=c11 -O2 -Wall -Wextra -Werror -Wno-unused-function test-opaque-ocean.c -o test-opaque-ocean $gst_flags -ldl -pthread
./test-opaque-ocean
# shellcheck disable=SC2086
cc -std=c11 -O2 -Wall -Wextra -Werror test-loader.c -o test-loader $gst_flags -ldl
MIRROR_OPAQUE_OCEAN=0 LD_PRELOAD="$(pwd)/libmirror-opaque-ocean-v1.so" ./test-loader
MIRROR_OPAQUE_OCEAN=1 LD_PRELOAD="$(pwd)/libmirror-opaque-ocean-v1.so" ./test-loader
sha256sum opaque-ocean.c libmirror-opaque-ocean-v1.so
