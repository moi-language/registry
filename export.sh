#!/usr/bin/env bash
# Input is a trusted local mpkg registry. No source program is executed.
set -euo pipefail
image=$(realpath "$1")
store=$(realpath "$2")
destination=$(realpath -m "$3")
[[ ! -e "$destination" ]]
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/public/v1" "$work/src"
cd "$work"
cp "$store/index" .
shopt -s nullglob
for file in "$store"/.moil-*.moipkg; do
    [[ -f "$file" && ! -L "$file" && $(stat -c %s "$file") -le 2097152 ]]
    cp "$file" .
done
[[ $(stat -c %s index) -le 2097152 ]]
moil "$image" run export
cp index index.yaml index.html public/v1/
while read -r root version symbol file; do
    dir="$root/$version"
    mkdir -p "src/$dir" "public/v1/packages/$dir"
    cp "$file" "public/v1/$file"
    cp "$file" "src/$dir/$symbol.moi"
    cp "$root-$version.yaml" "src/$dir/mpkg.yaml"
done <inventory
for manifest in src/*/*/mpkg.yaml; do
    path=${manifest%/*}
    version=${path##*/}
    parent=${path%/*}
    root=${parent##*/}
    dest="$work/public/v1/packages/$root/$version"
    archive="$root-$version.tar.gz"
    cp "$manifest" "$dest/"
    tar -C "$path" --sort=name --format=gnu --owner=0 --group=0 --numeric-owner \
        --mtime=@0 --mode='u=rwX,go=rX' -cf - . | gzip -n >"$dest/$archive"
    (cd "$dest" && sha256sum "$archive" >checksum.sha256)
done
mkdir -p "$(dirname "$destination")"
mv "$work/public" "$destination"
