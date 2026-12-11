#!/bin/sh
set -eu
cd "$(dirname "$0")"
if command -v pkg-config >/dev/null 2>&1 && pkg-config --exists libdrm; then
    cflags=$(pkg-config --cflags libdrm)
elif [ -f ../etnaviv-submit-trace-v2/headers/drm.h ]; then
    cflags=-I../etnaviv-submit-trace-v2/headers
else
    echo 'No existing libdrm headers found through pkg-config or ../etnaviv-submit-trace-v2/headers' >&2
    exit 1
fi
gcc -std=c11 -O2 -Wall -Wextra -Werror $cflags -o counter-caps counter-caps.c
gcc -std=c11 -O2 -Wall -Wextra -Werror $cflags -o test-caps test-caps.c
./test-caps > test-output.jsonl
python3 check-test-output.py < test-output.jsonl
