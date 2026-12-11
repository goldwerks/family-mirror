#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p tracker-fixture-out
cc -std=c11 -O2 -Wall -Wextra -Werror -Wno-misleading-indentation test-tracker.c -o tracker-fixture-out/test-tracker
./tracker-fixture-out/test-tracker
