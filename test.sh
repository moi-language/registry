#!/usr/bin/env bash
set -euo pipefail
dir=$(cd "$(dirname "$0")" && pwd)
image=$(realpath "$1")
work=$(mktemp -d)
cleanup() {
    if [[ -n ${server:-} ]]; then kill "$server" 2>/dev/null || :; fi
    rm -rf -- "$work"
}
trap cleanup EXIT
cd "$work"
mkdir store author consumer
export MOIL_REGISTRY="$work/store"
cd author
printf 'formatVersion: 1\nrootPackage: demo.math\nversion: "1.0.0"\n' >mpkg.yaml
printf 'package demo.math\npublic class Answer { public constructor() {} public method value(): int { return 42 } }\n' > Answer.moi
mpkg publish --manifest Answer.moi
if mpkg publish --manifest Answer.moi; then exit 1; fi
cd ..
bash "$dir/export.sh" "$image" store public
bash "$dir/export.sh" "$image" store repeat
diff -r public repeat
if [[ -n ${REGISTRY_DEMO_DIR:-} ]]; then
    [[ ! -e "$REGISTRY_DEMO_DIR" ]]
    cp -R public "$REGISTRY_DEMO_DIR"
fi
(cd public/v1/packages/demo.math/1.0.0 && sha256sum -c checksum.sha256 && tar -tzf demo.math-1.0.0.tar.gz | grep -Fx ./Answer.moi)
echo broken >>"$(find store -name '*.moipkg' -print -quit)"
if bash "$dir/export.sh" "$image" store bad; then exit 1; fi
bash "$dir/serve.sh" "$image" public 127.0.0.1:18081 &
server=$!
base=http://127.0.0.1:18081
curl -fsS --retry 5 --retry-connrefused "$base/v1/index" | grep -F 'demo.math 1.0.0'
[[ -z $(find public -name '*.yaml') ]]
curl -fsS "$base/cgi-bin/search?q=math" | grep -Fx 'demo.math 1.0.0'
[[ -z $(curl -fsS "$base/cgi-bin/search?q=other") ]]
[[ $(curl -s -o /dev/null -w '%{http_code}' "$base/cgi-bin/search?q=../") == 400 ]]
[[ $(curl -s -X POST -o /dev/null -w '%{http_code}' "$base/cgi-bin/search") == 405 ]]
cd consumer
export MOIL_REGISTRY="$base/v1"
mpkg init example
mpkg search math | grep 'demo.math 1.0.0'
mpkg add demo.math
grep -F '  demo.math: "^1.0.0"' mpkg.yaml
printf 'package example\nimport demo.math.Answer\nfunc main(): int { return Answer().value() }\n' >Main.moi
rm .moil-*.moipkg
mpkg fetch --locked
kill "$server"
server=
mpkg fetch --locked --offline
mpkg check --locked --offline
status=0
mpkg run --locked --offline || status=$?
[[ "$status" == 42 ]]
echo 'Registry HTTP, archives and offline consumer passed'
