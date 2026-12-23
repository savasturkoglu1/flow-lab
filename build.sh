#!/bin/sh
# Builds blood/sim.blood -> dist/sim.wasm and copies the static page into dist/.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
export PATH="$HOME/.blood/bin:$PATH"
export BLOOD_CC="${BLOOD_CC:-/opt/homebrew/opt/llvm/bin/clang}"
export BLOOD_WASM_LD="${BLOOD_WASM_LD:-/opt/homebrew/bin/wasm-ld}"

mkdir -p "$here/dist"
(
    cd "$here/blood"
    blood build sim.root --cdylib --target wasm32-unknown-unknown -o "$here/dist/sim.wasm"
)
cp "$here/web/index.html" "$here/web/app.js" "$here/web/sim.js" "$here/dist/"
printf 'built %s\n' "$here/dist/sim.wasm"
