#!/usr/bin/env bash
# Run from a trusted registry checkout. Extract only regular source blobs.
set -euo pipefail
dir=$(cd "$(dirname "$0")" && pwd)
image=$(realpath "$1")
name=$2 version=$3 commit=$4 number=$5
[[ $name =~ ^[a-zA-Z_][a-zA-Z_0-9.]*$ && $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
[[ $commit =~ ^[a-f0-9]{40}$ && $number =~ ^[0-9]{6}$ ]]
dest="$dir/releases/$number-$name-$version"
[[ ! -e "$dest" ]]
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
cp "$dir/worker/owners.yaml" .
origin=${MOI_RECEIPT_BASE:-https://pub-aad4f2f2b08d47fe9c3ea1c04b421152.r2.dev}
curl -q -fsS --proto '=https' --max-time 30 --max-filesize 2048 \
    "$origin/requests/$name/$version/$commit.yaml" -o request.yaml
repo=$(moil "$image" run receipt "$name" "$version" "$commit")
[[ $repo =~ ^[a-zA-Z0-9-]+/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$ ]]
git init -q --bare source.git
export GIT_TERMINAL_PROMPT=0
git -C source.git remote add origin "https://github.com/$repo.git"
git -C source.git config remote.origin.promisor true
git -C source.git config remote.origin.partialclonefilter blob:none
git -C source.git fetch --quiet --no-tags --depth=1 --filter=blob:none origin "$commit"
[[ $(git -C source.git rev-parse 'FETCH_HEAD^{commit}') == "$commit" ]]
git -C source.git ls-tree -z "$commit" >tree
count=0
while IFS= read -r -d '' item; do
    file=${item#*$'\t'}
    [[ $file == mpkg.yaml || $file =~ ^[A-Za-z_][A-Za-z0-9_]*\.moi$ ]] || continue
    [[ $item == "100644 blob "* || $item == "100755 blob "* ]]
    (( ++count <= 65 ))
    git -C source.git show "$commit:$file" | head -c 2097153 >"$file"
    [[ $(wc -c <"$file") -le 2097152 ]]
done <tree
[[ -f mpkg.yaml && $count -gt 1 ]]
moil "$image" run review "$name" "$version" "$commit"
cp -R "$dir/releases" candidate
target="candidate/$number-$name-$version"
mkdir "$target"
cp mpkg.yaml ./*.moi request.yaml "$target/"
bash "$dir/catalog.sh" candidate "$image" public
mkdir "$dest"
cp "$target"/* "$dest/"
printf 'Validated for review: %s\n' "$dest"
