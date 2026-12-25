#!/usr/bin/env bash
# Build from the same validated resolver, digest and lock as the SDK.
set -euo pipefail
src=$(cd "$1" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$2"
out=$(cd "$2" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cp "$src"/*.moi "$src/moislang.properties" "$work/"
cd "$work"
moil build Main.moi -o "$out/mpkg.mlbc"
cp "$here/Main.moi" Main.moi
moil build Main.moi -o "$out/registry.mlbc"
