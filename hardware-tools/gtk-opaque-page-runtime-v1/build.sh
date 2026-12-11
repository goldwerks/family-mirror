#!/bin/sh
set -eu
cd "$(dirname "$0")"
cc -std=c11 -O2 -fPIC -shared -Wall -Wextra -Werror -Wno-misleading-indentation \
  $(pkg-config --cflags cairo) gtk-opaque-runtime.c \
  -o libmirror-gtk-opaque-page-runtime-v1.so $(pkg-config --libs cairo) -ldl -pthread
sha256sum libmirror-gtk-opaque-page-runtime-v1.so
