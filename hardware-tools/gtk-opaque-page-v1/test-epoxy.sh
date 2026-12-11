#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p fixture-out/providers fixture-out/epoxy-logs
cc -std=c11 -O2 -fPIC -shared -Wall -Wextra -Werror -Wl,-soname,libGLESv2.so.2 fixture-gl.c -o fixture-out/providers/libGLESv2.so.2
cc -std=c11 -O2 -fPIC -shared -Wall -Wextra -Werror -Wl,-soname,libEGL.so.1 fixture-egl.c -o fixture-out/providers/libEGL.so.1 -ldl
cc -std=c11 -O2 -Wall -Wextra -Werror fixture-epoxy.c -o fixture-out/epoxy-fixture -Wl,--no-as-needed -l:libepoxy.so.0 -Wl,--as-needed -ldl
test -f fixture-out/libaudit-test.so || { echo 'Run test-fixture.sh first' >&2; exit 2; }
LD_LIBRARY_PATH="$PWD/fixture-out/providers" LD_PRELOAD="$PWD/fixture-out/libaudit-test.so" MIRROR_GTK_OPAQUE_PAGE_MODE=audit MIRROR_GTK_OPAQUE_PAGE_DIR="$PWD/fixture-out/epoxy-logs" ./fixture-out/epoxy-fixture
python3 - <<'PY'
import glob,json,os
p=max(glob.glob('fixture-out/epoxy-logs/*.jsonl'),key=lambda x:os.stat(x).st_mtime)
r=[json.loads(x) for x in open(p)]
imp=[x for x in r if x['type']=='egl_import']
assert len(imp)==1 and imp[0]['known']==7 and imp[0]['width']==1080 and imp[0]['height']==1920 and imp[0]['fourcc']==0x34325258 and imp[0]['attributes_complete'],imp
assert len([x for x in r if x['type']=='context_current'])==2
assert len([x for x in r if x['type']=='image_texture'])==1
assert len([x for x in r if x['type']=='texture_generate'])==1
assert len([x for x in r if x['type']=='texture_storage'])==1
assert len([x for x in r if x['type']=='texture_delete'])==1
assert len([x for x in r if x['type']=='image_destroy'])==1
assert r[-1]['type']=='summary' and r[-1]['dropped']==0,r[-1]
print('Epoxy metadata fixture passed:',p)
PY
