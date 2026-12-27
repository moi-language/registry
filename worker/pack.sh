#!/usr/bin/env bash
# Include only tested output, tooling and a local demo outside of the Worker.
set -euo pipefail
demo=$(realpath "$1")
archive=$(realpath -m "$2")
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/worker/.cloudflare" "$work/worker/demo"
cp -R .cloudflare/output "$work/worker/.cloudflare/"
cp -R "$demo/v1" "$work/worker/demo/"
cp README.md package.json package-lock.json local.mjs worker.test.mjs "$work/worker/"
cp -R migrations "$work/worker/"
cp identity.mjs Policy.moi worker.mjs publication.mjs submit.mjs owners.yaml cloudflare.config.ts vite.config.ts "$work/worker/"
cp ../PUBLISHING.md ../LICENSE ../NOTICE "$work/worker/"
tar -C "$work" -czf "$archive" worker
