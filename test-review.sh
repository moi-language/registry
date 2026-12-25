#!/usr/bin/env bash
set -euo pipefail
dir=$(cd "$(dirname "$0")" && pwd)
image=$(realpath "$1")
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir -p bin worker releases repo
cp "$dir"/{review,catalog,export}.sh .
export PATH="$work/bin:$PATH"
cat >bin/curl <<'SH'
#!/usr/bin/env bash
set -eu
cp "$RECEIPT" request.yaml
SH
chmod +x bin/curl
export RECEIPT="$work/fixture"
git -C repo init -q
git -C repo config uploadpack.allowFilter true
printf 'formatVersion: 1\nrootPackage: demo.math\nversion: "1.0.0"\n' >repo/mpkg.yaml
echo 'package demo.math' >repo/Answer.moi
echo 'ignored' >repo/Other.txt
git -C repo add .
git -C repo -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm fixture
commit=$(git -C repo rev-parse HEAD)
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.file://$work/repo.insteadOf" GIT_CONFIG_VALUE_0=https://github.com/example/math.git
printf 'formatVersion: 1\npackage: demo.math\nversion: 1.0.0\nownerId: "123"\nrepository: example/math\ncommit: "%s"\n' "$commit" >fixture
echo 'demo.math: "456 example/math"' >worker/owners.yaml
if bash review.sh "$image" demo.math 1.0.0 "$commit" 000001; then exit 1; fi
echo 'demo.math: "123 example/math"' >worker/owners.yaml
if bash review.sh "$image" demo.math 2.0.0 "$commit" 000001; then exit 1; fi
bash review.sh "$image" demo.math 1.0.0 "$commit" 000001
cmp repo/Answer.moi releases/000001-demo.math-1.0.0/Answer.moi
test ! -e releases/000001-demo.math-1.0.0/Other.txt
if bash review.sh "$image" demo.math 1.0.0 "$commit" 000002; then exit 1; fi
echo 'Offline publication review passed'
