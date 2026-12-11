#!/bin/sh
set -eu
cd "$(dirname "$0")"
test "$(uname -s)" = Linux
mkdir -p output
stage="$PWD"
base_headers="$stage/headers/usr/include/gstreamer-1.0"
src="$stage/source/gst-plugins-bad-1.26.2"
# Only the v4l2codecs plugin is compiled. All runtime dependencies are existing DSOs.
cc -O2 -g -fPIC -fvisibility=hidden -DHAVE_CONFIG_H -D_GNU_SOURCE \
  -Wall -Wextra -Wno-unused-parameter -Werror=implicit-function-declaration \
  -I"$stage/build" -I"$base_headers" \
  -I"$stage/headers/usr/include/gstreamer-1.0" \
  -I"$stage/headers/usr/include/gudev-1.0" \
  -I"$stage/headers/usr/include" -I"$src/gst-libs" -I"$src/sys/v4l2codecs" \
  $(pkg-config --cflags gobject-2.0) \
  -shared -Wl,-z,defs -Wl,--build-id=sha1 \
  -o "$stage/output/libgstv4l2codecs.so" \
  "$src"/sys/v4l2codecs/*.c \
  -Wl,-l:libgstcodecs-1.0.so.0 -Wl,-l:libgstcodecparsers-1.0.so.0 \
  -Wl,-l:libgstallocators-1.0.so.0 -Wl,-l:libgstpbutils-1.0.so.0 \
  -Wl,-l:libgstvideo-1.0.so.0 -Wl,-l:libgstbase-1.0.so.0 \
  -Wl,-l:libgstreamer-1.0.so.0 -Wl,-l:libgudev-1.0.so.0 \
  $(pkg-config --libs gobject-2.0)
