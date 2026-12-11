#!/bin/sh
set -eu
umask 077
src=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
out=${1:-"$src/build"}
mkdir -p -- "$out"
out=$(CDPATH= cd -- "$out" && pwd)
cc=${CC:-cc}
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -fPIC -shared \
    "$src/video_sample_audit.c" -o "$out/libmirror-video-sample-audit-v1.so" -ldl -pthread
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -fPIC -shared \
    "$src/fake_pull.c" -o "$out/libfixture-pull.so" -ldl -pthread
"$cc" -std=c11 -O2 -Wall -Wextra -Werror "$src/fixture.c" \
    -L"$out" -lfixture-pull -Wl,-rpath,'$ORIGIN' -ldl -pthread -o "$out/WebKitWebProcess"
cp -- "$out/WebKitWebProcess" "$out/NotWebKitWebProcess"
printf '%s\n' "Built helper and fixtures in $out; nothing installed."
