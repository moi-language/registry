# Moi Registry preview

The [serverless package](worker/README.md) runs on Cloudflare Workers
with the existing R2 bucket. A Linux deployment runs Moi bytecode under
BusyBox HTTPD. The Worker sends readers to [MoiDoks](https://moi-language.github.io/moidoks/packages/). Linux exports a standalone catalog. The SDK reads the original v1 index
and verifies each downloaded source against the lock. Publishing is a
reviewed operation via GitHub Actions. The Worker also accepts [OAuth-authenticated publication requests](PUBLISHING.md)
when enabled. The Linux download server remains read-only.

| GET | Response |
| --- | --- |
| `/v1/` | Searchable package page on Linux |
| `/cgi-bin/search?q=math` | Active releases as plain text (one name and version per line), filtered by an identifier fragment |
| `/v1/packages/demo.math/1.0.0/demo.math-1.0.0.tar.gz` | Reproducible source archive |
| `/v1/packages/demo.math/1.0.0/checksum.sha256` | SHA-256 of the archive |
| `/v1/index` and `/v1/.moil-*.moipkg` | SDK resolution and content-addressed downloads |

Standalone YAML files are excluded from the public tree. Project manifests stay inside source archives. Retire old standalone objects when upgrading an existing bucket.

R2 serves the static files. Use `/v1/index.html` explicitly on object
storage. The Worker supports the CGI search path and `/v1/search?q=math`.
Its HTTP handler uses the R2 binding. No persistent Linux host is required.

## Build and run on Linux x86_64

Use Bash, GNU tar and coreutils, gzip, curl, BusyBox with CGI support,
and a matching Moi SDK with `moil` and `mpkg` on PATH. The preview uses
BusyBox 1.37.0. Set `MPKG_REPO` to a checkout of the revision in
`mpkg.revision`. Run from the Registry checkout with a fresh
output directory.

```sh
test "$(git -C "$MPKG_REPO" rev-parse HEAD)" = "$(cat mpkg.revision)"
bash ./build.sh "$MPKG_REPO" build/registry
image=build/registry/registry.mlbc
bash ./test.sh "$image"
bash ./test-r2.sh
bash ./test-review.sh "$image"
bash ./catalog.sh releases "$image" build/public
bash ./serve.sh "$image" build/public
```

The server binds to loopback on port 8080. Put TLS and request limits
at the reverse proxy before exposing it. For the Actions artifact, extract
it into a fresh directory on the host and run the following with the
matching `moil` and BusyBox on PATH as an unprivileged user.

```sh
tar -xzf registry-linux-x86_64.tar.gz
bash ./serve.sh host/libexec/mpkg/registry.mlbc public
```

To use an existing local mpkg store instead of the reviewed release tree,
run `bash ./export.sh "$image" "$MOIL_REGISTRY" build/public`
before starting the service. Export requires a new output path and a
complete index. It verifies the SHA-256 of every indexed source, including
withdrawn versions. Use `MOIL_REGISTRY=http://127.0.0.1:8080/v1 mpkg search`
from another shell. For a remote mirror use HTTPS.

## Publishing to Cloudflare R2

1. Add a [reviewed release](releases/README.md) to the default branch.
   Publishing to a local directory does not upload a package.
2. Run the **Moi Registry** workflow without enabling publication. It
   builds the two Moi programs, tests the HTTP service in isolation,
   and uploads the Linux archive. The pinned inputs come from moi-language/moil, moi-language/packaging and
   moi-language/mpkg. The CI uses a verified preview.10 CLI with the pinned library.
3. Protect the GitHub environment `registry-production`. Set the variable
   `R2_ACCOUNT_ID` and the secrets `MOIL_BKTREGISTRY_ACCESS_KEY_ID`
   and `MOIL_BKTREGISTRY_SECRET_ACCESS_KEY` for a read/write S3 credential
   restricted to the `moil-registry` bucket. The initial `v1/index`
   must exist and contain a single LF for an empty catalog. Use one
   writer for this bucket. Never include credentials in the SDK.
4. Enable `publish` on a second manual run. The uploader requires curl
   with variable expansion and AWS SigV4. Immutable objects are created
   conditionally and a conflict is accepted only for identical bytes.
   The index uses the previous ETag. The HTML catalog follows separately.
   If that upload fails, rerun the same revision.
5. Check the public index and install a released package in a clean
   project. For production use a custom domain. The SDK preview defaults
   to the development endpoint. Override it using `MOIL_REGISTRY`.

The R2 publishing simulation exercises stale ETags, duplicate uploads,
changed archives and missing releases without a live account. A real
signed upload, public DNS and a persistent host need separate verification.
