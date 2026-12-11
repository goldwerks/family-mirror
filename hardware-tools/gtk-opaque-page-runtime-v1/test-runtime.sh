#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p fixture-out/unit-status
chmod 700 fixture-out/unit-status
cc -std=c11 -O2 -Wall -Wextra -Werror -Wno-misleading-indentation \
  $(pkg-config --cflags cairo) test-runtime.c -o fixture-out/runtime-tests \
  $(pkg-config --libs cairo) -ldl -pthread
./fixture-out/runtime-tests "$PWD/fixture-out/unit-status"
