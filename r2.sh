#!/usr/bin/env bash
# A single reviewed workflow is the writer. Do not put credentials in argv.
set -euo pipefail
: "${MOIL_BKTREGISTRY_ACCESS_KEY_ID:?}" "${MOIL_BKTREGISTRY_SECRET_ACCESS_KEY:?}"
[[ $R2_ACCOUNT_ID =~ ^[0-9a-f]{32}$ ]]
endpoint="https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com/moil-registry/v1"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$1/v1"
request() {
    curl -q -sS --proto '=https' --globoff --max-time 120 --aws-sigv4 aws:amz:auto:s3 \
        --variable %MOIL_BKTREGISTRY_ACCESS_KEY_ID --variable %MOIL_BKTREGISTRY_SECRET_ACCESS_KEY \
        --expand-user '{{MOIL_BKTREGISTRY_ACCESS_KEY_ID}}:{{MOIL_BKTREGISTRY_SECRET_ACCESS_KEY}}' "$@"
}
request -f -D "$work/headers" -o "$work/previous" "$endpoint/index"
etag=$(awk 'tolower($1)=="etag:" {gsub(/\r/,"",$2); print $2}' "$work/headers")
[[ $etag =~ ^\"[a-fA-F0-9-]+\"$ ]]
while IFS= read -r row || [[ -n $row ]]; do
    [[ -z $row ]] && continue
    grep -Fqx -- "$row" index || grep -Fqx -- "! $row" index || {
        echo 'Rejecting dropped or rewritten package version' >&2
        exit 1
    }
done <"$work/previous"
put() {
    local key=$1 condition=$2 mime=application/octet-stream status
    case "$key" in
        *.yaml) mime=application/yaml ;;
        *.html) mime='text/html; charset=utf-8' ;;
        *.tar.gz) mime=application/gzip ;;
        *.sha256) mime=text/plain ;;
    esac
    status=$(request -H "$condition" -H "Content-Type: $mime" --upload-file "$key" \
        -o "$work/reply" -w '%{http_code}' "$endpoint/$key")
    if [[ $status == 412 && $condition == 'If-None-Match: *' ]]; then
        request -f -o "$work/copy" "$endpoint/$key"
        cmp "$key" "$work/copy"
    elif [[ $status != 200 && $status != 201 && $status != 204 ]]; then
        echo "R2 rejected $key ($status)" >&2
        exit 1
    fi
}
shopt -s nullglob
for key in .moil-*.moipkg packages/*/*/*; do
    put "$key" 'If-None-Match: *'
done
put index "If-Match: $etag"
put index.yaml 'Cache-Control: no-cache'
put index.html 'Cache-Control: no-cache'
