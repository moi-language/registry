#!/usr/bin/env bash
# Serve only the exported tree. Keep executable bytecode outside the document root.
set -euo pipefail
export MOI_REGISTRY_IMAGE=$(realpath "$1")
export MOI_REGISTRY_ROOT=$(realpath "$2")
[[ -f "$MOI_REGISTRY_IMAGE" && -f "$MOI_REGISTRY_ROOT/v1/index" ]]
mkdir -p "$MOI_REGISTRY_ROOT/cgi-bin"
cat >"$MOI_REGISTRY_ROOT/cgi-bin/search" <<'CGI'
#!/bin/sh
cd "$MOI_REGISTRY_ROOT/v1" || exit 1
exec moil "$MOI_REGISTRY_IMAGE" run search
CGI
chmod 755 "$MOI_REGISTRY_ROOT/cgi-bin/search"
exec busybox httpd -f -p "${3:-127.0.0.1:8080}" -h "$MOI_REGISTRY_ROOT"
