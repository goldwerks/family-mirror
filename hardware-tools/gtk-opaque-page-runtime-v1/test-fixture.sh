#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p fixture-out/status-enabled fixture-out/status-observe fixture-out/status-role
chmod 700 fixture-out/status-enabled fixture-out/status-observe fixture-out/status-role
cc -std=c11 -O1 -fPIC -shared -Wall -Wextra -Werror -Wno-misleading-indentation $(pkg-config --cflags cairo) fixture-gdk.c -o fixture-out/libgdk-3.so.0 $(pkg-config --libs cairo)
cc -std=c11 -O1 -Wall -Wextra -Werror -Wno-misleading-indentation $(pkg-config --cflags cairo) fixture-main.c -o fixture-out/fixture -Lfixture-out -Wl,-rpath,'$ORIGIN' -l:libgdk-3.so.0 $(pkg-config --libs cairo)
cc -std=c11 -O2 -DGO_TEST -fPIC -shared -Wall -Wextra -Werror -Wno-misleading-indentation $(pkg-config --cflags cairo) gtk-opaque-runtime.c -o fixture-out/libruntime-test.so $(pkg-config --libs cairo) -ldl -pthread
for mode in enabled observe; do
  LD_LIBRARY_PATH="$PWD/fixture-out${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" LD_PRELOAD="$PWD/fixture-out/libruntime-test.so" MIRROR_GTK_OPAQUE_RUNTIME_MODE="$mode" MIRROR_GTK_OPAQUE_RUNTIME_STATUS_DIR="$PWD/fixture-out/status-$mode" ./fixture-out/fixture
done
# Production must not activate in this non-Python process, even with opt-in.
test -f libmirror-gtk-opaque-page-runtime-v1.so || sh build.sh
LD_LIBRARY_PATH="$PWD/fixture-out" LD_PRELOAD="$PWD/libmirror-gtk-opaque-page-runtime-v1.so" MIRROR_GTK_OPAQUE_RUNTIME_MODE=enabled MIRROR_GTK_OPAQUE_RUNTIME_STATUS_DIR="$PWD/fixture-out/status-role" ./fixture-out/fixture
python3 - <<'PY'
import glob,json,os
for mode in ('enabled','observe'):
    p=max(glob.glob('fixture-out/status-'+mode+'/*.json'),key=os.path.getmtime)
    s=json.load(open(p))
    assert s['gdk_calls']==1 and s['map_calls']==1 and s['skipped_regions']==0,s
    assert s['mode']==mode and s['gdk_identity']==-1 and not s['tracker_failed'],s
    assert not s['treatment_ready'] and not s['io_error'] and os.path.getsize(p)<2048,s
assert not glob.glob('fixture-out/status-role/*')
print('Cairo forwarding, wrong-loaded-GDK fallback, observe mode and production process guard passed')
PY
