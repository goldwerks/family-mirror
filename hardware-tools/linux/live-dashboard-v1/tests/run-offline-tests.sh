#!/bin/sh
set -eu
work=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cc -std=c11 -O2 -Wall -Wextra -Werror "$work/test-ui-diff.c" -o "$work/test-ui-diff"
"$work/test-ui-diff"
cc -std=c11 -O2 -Wall -Wextra -Werror "$work/test-ui-frame-guard.c" -o "$work/test-ui-frame-guard"
"$work/test-ui-frame-guard"
