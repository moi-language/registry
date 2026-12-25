#!/usr/bin/env bash
# Rebuild releases in the reviewed publication order. Isolate compiler
# inputs and never run code from a package, even when it contains Main.moi.
set -euo pipefail
export LC_ALL=C
dir=$(cd "$(dirname "$0")" && pwd)
catalog=$(realpath "$1")
image=$(realpath "$2")
destination=$(realpath -m "$3")
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export MOIL_REGISTRY="$work/store"
mkdir "$MOIL_REGISTRY"
printf '\n' >"$MOIL_REGISTRY/index"
shopt -s nullglob
for release in "$catalog"/[0-9]*; do
    [[ -d "$release" && ! -L "$release" && -f "$release/mpkg.yaml" && ! -L "$release/mpkg.yaml" ]]
    project=$(mktemp -d "$work/project.XXXXXX")
    cp "$release/mpkg.yaml" "$project/"
    files=("$release"/*.moi)
    (( ${#files[@]} > 0 ))
    for file in "${files[@]}"; do
        [[ -f "$file" && ! -L "$file" ]]
        cp "$file" "$project/"
    done
    (cd "$project" && mpkg publish --manifest ./*.moi)
done
if [[ -f "$catalog/withdrawn" ]]; then
    while read -r name version extra; do
        [[ -n "$name" && -n "$version" && -z "$extra" ]]
        mpkg withdraw "$name" "$version"
    done <"$catalog/withdrawn"
fi
bash "$dir/export.sh" "$image" "$MOIL_REGISTRY" "$destination"
