#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p fixture-out/providers fixture-out/epoxy-status
chmod 700 fixture-out/epoxy-status
cc -std=c11 -O2 -fPIC -shared -Wall -Wextra -Werror -Wl,-soname,libGLESv2.so.2 fixture-gl.c -o fixture-out/providers/libGLESv2.so.2
cc -std=c11 -O2 -fPIC -shared -Wall -Wextra -Werror -Wl,-soname,libEGL.so.1 fixture-egl.c -o fixture-out/providers/libEGL.so.1 -ldl
cc -std=c11 -O2 -Wall -Wextra -Werror fixture-epoxy.c -o fixture-out/epoxy-fixture -Wl,--no-as-needed -l:libepoxy.so.0 -Wl,--as-needed -ldl
test -f fixture-out/libruntime-test.so || { echo 'Run test-fixture.sh first' >&2; exit 2; }
LD_LIBRARY_PATH="$PWD/fixture-out/providers" LD_PRELOAD="$PWD/fixture-out/libruntime-test.so" MIRROR_GTK_OPAQUE_RUNTIME_MODE=enabled MIRROR_GTK_OPAQUE_RUNTIME_STATUS_DIR="$PWD/fixture-out/epoxy-status" ./fixture-out/epoxy-fixture
python3 - <<'PY'
import glob,json,os
p=max(glob.glob('fixture-out/epoxy-status/*.json'),key=os.path.getmtime)
s=json.load(open(p))
assert s['gdk_identity']==0 and s['gdk_calls']==0 and s['skipped_regions']==0 and not s['tracker_failed'],s
assert all(s[k]==0 for k in ('live_contexts','live_images','live_textures')),s
assert not s['io_error'] and os.path.getsize(p)<2048,s
print('EGL/GLES/libepoxy return values, errno, aliases, getProcAddress and pre-GDK lifetime tracking passed')
PY
