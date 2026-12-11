#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p fixture-out/logs
cc -std=c11 -O1 -fPIC -shared -Wall -Wextra -Werror -Wno-misleading-indentation $(pkg-config --cflags cairo) fixture-gdk.c -o fixture-out/libgdk-3.so.0 $(pkg-config --libs cairo)
cc -std=c11 -O1 -Wall -Wextra -Werror -Wno-misleading-indentation $(pkg-config --cflags cairo) fixture-main.c -o fixture-out/fixture -Lfixture-out -Wl,-rpath,'$ORIGIN' -l:libgdk-3.so.0 $(pkg-config --libs cairo)
cc -std=c11 -O2 -DGO_TEST -fPIC -shared -Wall -Wextra -Werror -Wno-misleading-indentation $(pkg-config --cflags cairo) gtk-background-audit.c -o fixture-out/libaudit-test.so $(pkg-config --libs cairo) -ldl -pthread
LD_LIBRARY_PATH="$PWD/fixture-out${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" LD_PRELOAD="$PWD/fixture-out/libaudit-test.so" MIRROR_GTK_OPAQUE_PAGE_MODE=audit MIRROR_GTK_OPAQUE_PAGE_DIR="$PWD/fixture-out/logs" ./fixture-out/fixture
python3 - <<'PY'
import glob,json
p=max(glob.glob('fixture-out/logs/*.jsonl'),key=lambda x:__import__('os').stat(x).st_mtime)
rows=[json.loads(x) for x in open(p)]
gates=[x for x in rows if x['type']=='region_query']
assert len(gates)==2 and [x['real_empty'] for x in gates]==[False,True],gates
assert all(x['real_empty']==x['returned_empty'] for x in gates)
exits=[x for x in rows if x['type']=='gdk_exit']
assert len(exits)==1 and exits[0]['map_calls']==1 and exits[0]['region_queries']==2,exits
assert rows[-1]['type']=='summary' and rows[-1]['dropped']==0,rows[-1]
print('Audit log fixture passed:',p)
PY
