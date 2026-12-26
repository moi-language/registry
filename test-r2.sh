#!/usr/bin/env bash
# Offline protocol fixture. Intercept curl at the process boundary only.
set -euo pipefail
dir=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
export PATH="$work:$PATH" STORE="$work/objects"
export R2_ACCOUNT_ID=00000000000000000000000000000000
export MOIL_BKTREGISTRY_ACCESS_KEY_ID=fixture MOIL_BKTREGISTRY_SECRET_ACCESS_KEY=fixture
mkdir -p objects site/v1/packages/demo/1.0.0
echo >objects/index
echo 'demo 1.0.0 Main digest' >site/v1/index
echo package >site/v1/packages/demo/1.0.0/checksum.sha256

echo html >site/v1/index.html
cat >curl <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
payload= headers= condition=
while (( $# )); do
    case "$1" in
        -D) headers=$2; shift ;;
        -o) target=$2; shift ;;
        --upload-file) payload=$2; shift ;;
        -H) [[ $2 != If-* ]] || condition=$2; shift ;;
        https://*) key=${1#*/v1/} ;;
    esac
    shift
done
if [[ -z $payload ]]; then
    if [[ -n $headers ]]; then printf 'ETag: "abcdef"\r\n' >"$headers"; fi
    cp "$STORE/$key" "$target"
    exit
fi
case "$key" in
    index)
        [[ $condition == 'If-Match: "abcdef"' ]]
        if [[ ${STALE:-} == true ]]; then echo 412; exit; fi ;;
    index.html) ;;
    *)
        [[ $condition == 'If-None-Match: *' ]]
        if [[ -e $STORE/$key ]]; then echo 412; exit; fi ;;
esac
mkdir -p "$(dirname "$STORE/$key")"
cp "$payload" "$STORE/$key"
echo 200
MOCK
chmod +x curl
bash "$dir/r2.sh" site
bash "$dir/r2.sh" site
diff -r site/v1 objects
echo hidden > site/v1/index.yaml
echo hidden > site/v1/packages/demo/1.0.0/mpkg.yaml
bash "$dir/r2.sh" site
[[ ! -e objects/index.yaml && ! -e objects/packages/demo/1.0.0/mpkg.yaml ]]
if STALE=true bash "$dir/r2.sh" site; then exit 1; fi
echo changed >site/v1/packages/demo/1.0.0/checksum.sha256
if bash "$dir/r2.sh" site; then exit 1; fi
grep -Fxq package objects/packages/demo/1.0.0/checksum.sha256
echo >site/v1/index
if bash "$dir/r2.sh" site; then exit 1; fi
grep -Fq 'demo 1.0.0' objects/index
echo 'R2 conditional requests passed offline'
