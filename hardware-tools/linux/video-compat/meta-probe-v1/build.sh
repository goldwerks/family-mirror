#!/bin/sh
set -eu
cd "$(dirname "$0")"
test "$(uname -s)" = Linux
CFLAGS="-O2 -Wall -Wextra -Werror -I$PWD/headers/usr/include/gstreamer-1.0 $(pkg-config --cflags gobject-2.0)"
LIBS="-Wl,-l:libgstreamer-1.0.so.0 -Wl,-l:libgstvideo-1.0.so.0 $(pkg-config --libs gobject-2.0) -ldl -pthread"
cc $CFLAGS -fPIC -shared -o libmirror-meta-probe-v1.so meta_probe_v1.c $LIBS
cc $CFLAGS -o test_meta_probe_v1 test_meta_probe_v1.c $LIBS
