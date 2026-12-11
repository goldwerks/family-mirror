#!/bin/sh
set -eu
cd "$(dirname "$0")"
cc -std=c11 -O2 -Wall -Wextra -Werror -Wno-unused-function -fPIC -shared etnaviv-submit-trace.c -o libmirror-etnaviv-submit-v2.so -ldl -pthread
cc -std=c11 -O2 -Wall -Wextra -Werror -Wno-unused-function test-submit-trace.c -o test-submit-trace -ldl -pthread
./test-submit-trace
cc -std=c11 -O2 -Wall -Wextra -Werror -Wno-unused-function test-packet-metadata.c -o test-packet-metadata
./test-packet-metadata
cc -std=c11 -O2 -Wall -Wextra -Werror test-loader.c -o test-loader -l:libdrm.so.2 -ldl
test_dir=$(mktemp -d /tmp/mirror-etnaviv-submit-tests-XXXXXX)
MIRROR_ETNAVIV_TRACE_DIR="$test_dir" MIRROR_ETNAVIV_TRACE_FLUSH_MS=50 LD_PRELOAD="$(pwd)/libmirror-etnaviv-submit-v2.so" ./test-loader
python3 test-decode-submit.py
python3 decode-submit.py "$test_dir"/*.bin
sha256sum etnaviv-submit-trace.c packet-metadata.h libmirror-etnaviv-submit-v2.so
printf 'Production loader trace: %s\n' "$test_dir"
