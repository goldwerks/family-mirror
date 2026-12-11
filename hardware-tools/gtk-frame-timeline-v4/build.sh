#!/bin/sh
set -eu
cd "$(dirname "$0")"
cflags=$(pkg-config --cflags glib-2.0)
gcc -std=c11 -O2 -Wall -Wextra -Werror -fPIC -shared $cflags -o libmirror-gtk-timeline-v4.so timeline_v4.c -ldl -pthread
gcc -std=c11 -O2 -Wall -Wextra -Werror -fPIC -shared $cflags -o libsync-test-stub.so test_sync_stub.c
gcc -std=c11 -O2 -Wall -Wextra -Werror $cflags -o test_sync test_sync.c -L. -lsync-test-stub -Wl,-rpath,'$ORIGIN'
python3 test_sync.py
