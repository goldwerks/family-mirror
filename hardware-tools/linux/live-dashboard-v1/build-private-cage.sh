#!/bin/sh
# Build only. No package install, no service edits, no launch, no library replacement.
set -eu
work=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
src="$work/cage-source"
deps=${MIRROR_DIRECT_DEPS:-"$work/../hardware-overlay-v1/deps"}
build="$work/build"
mkdir -p "$build"
test -f "$deps/usr/include/wlroots-0.18/wlr/types/wlr_output_layer.h"
test -f "$deps/usr/include/libdrm/drm.h"
printf '%s\n' '#define CAGE_HAS_XWAYLAND 0' '#define CAGE_VERSION "0.2.0-mirror-live-dashboard-v1"' > "$build/config.h"
wayland-scanner server-header /usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml "$build/xdg-shell-protocol.h"
# Do not query wlroots.pc: its private Requires list pulls unnecessary development trees.
# All runtime dependencies remain the already installed matching system libraries.
cc -std=c11 -O2 -g -Wall -Wextra -Werror -Wundef -Wno-unused-parameter \
  -DWLR_USE_UNSTABLE -I"$build" -I"$src" \
  -I"$deps/usr/include" -I"$deps/usr/include/wlroots-0.18" -I"$deps/usr/include/libdrm" \
  $(pkg-config --cflags wayland-server xkbcommon pixman-1) \
  "$src/cage.c" "$src/idle_inhibit_v1.c" "$src/output.c" "$src/seat.c" \
  "$src/view.c" "$src/xdg_shell.c" "$src/cached-overlay.c" "$src/live-ui.c" \
  -o "$build/cage-live-dashboard-v1" \
  -Wl,-z,relro,-z,now -l:libwlroots-0.18.so -l:libdrm.so.2 \
  $(pkg-config --libs wayland-server xkbcommon pixman-1) -lm
sha256sum "$build/cage-live-dashboard-v1"
ldd "$build/cage-live-dashboard-v1"
printf '%s\n' 'Built private Cage only. No experiment has been launched.'
