#!/bin/sh
# Download the WLED sources the engine port is based on (reference only; not committed).
set -e
TAG="${1:-v16.0.1}"
DIR="$(dirname "$0")/wled-src"
mkdir -p "$DIR"
for f in FX.h FX.cpp FX_fcn.cpp colors.cpp colors.h palettes.cpp json.cpp cfg.cpp bus_manager.cpp bus_manager.h const.h util.cpp wled_math.cpp fcn_declare.h \
         wled_server.cpp wled.cpp \
         src/dependencies/fastled_slim/fastled_slim.h src/dependencies/fastled_slim/fastled_slim.cpp; do
  out="$DIR/$(basename "$f")"
  curl -sfL "https://raw.githubusercontent.com/wled/WLED/$TAG/wled00/$f" -o "$out" && echo "fetched $f"
done
echo "$TAG" > "$DIR/VERSION"
