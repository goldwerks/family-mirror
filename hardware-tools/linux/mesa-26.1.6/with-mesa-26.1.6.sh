#!/bin/sh
set -eu
export LD_LIBRARY_PATH=/usr/local/lib/family-mirror/mesa-26.1.6/usr/lib/aarch64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}
export LIBGL_DRIVERS_PATH=/usr/local/lib/family-mirror/mesa-26.1.6/usr/lib/aarch64-linux-gnu/dri
export GBM_BACKENDS_PATH=/usr/local/lib/family-mirror/mesa-26.1.6/usr/lib/aarch64-linux-gnu/gbm
export __EGL_VENDOR_LIBRARY_FILENAMES=/usr/local/lib/family-mirror/mesa-26.1.6/egl-vendor.json
exec "$@"
