#!/bin/sh
set -eu
# Accept ONLY the separately compiled WM_TEST_ENABLE helper. No service changes.
test "$#" -eq 1 || { echo "usage: $0 /absolute/path/to/test-enabled-helper.so" >&2;exit 2; }
candidate=$(realpath "$1")
test -f "$candidate"
cd "$(dirname "$0")"
mkdir -p coverage-build/providers coverage-build/logs
chmod 700 coverage-build coverage-build/providers coverage-build/logs
cc=${CC:-gcc}
common='-std=c11 -O2 -Wall -Wextra -Werror -fPIC'
$cc $common -shared -Wl,-soname,libGLESv2.so.2 -o coverage-build/providers/libGLESv2.so.2 fake-gles.c
$cc $common -shared -Wl,-soname,libEGL.so.1 -o coverage-build/providers/libEGL.so.1 fake-egl.c -ldl
$cc $common -pie -o coverage-build/epoxy-client epoxy-client.c -Wl,--no-as-needed -l:libepoxy.so.0 -Wl,--as-needed -ldl
providers=$(realpath coverage-build/providers)
logs=$(realpath coverage-build/logs)
# Replacement providers contain no GPU entry points. Do not add real-provider
# directories here: an unexpected provider name must fail this isolated probe.
env LD_PRELOAD="$candidate" LD_LIBRARY_PATH="$providers" MIRROR_WEBKIT_GL_META_DIR="$logs" coverage-build/epoxy-client
python3 check-epoxy-log.py "$logs"
printf 'Metadata logs: %s\n' "$logs"
