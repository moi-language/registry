# Moi Registry on Cloudflare Workers

The Worker streams releases from the existing `moil-registry` R2 bucket.
It serves GET and HEAD requests. Publishing still goes through reviewed
releases and the separate R2 publisher. No CGI server, database, S3 access
key or private token is needed for downloads. The optional submission
endpoint requires GitHub OAuth. See [publisher setup](../PUBLISHING.md)
or PUBLISHING.md in the prebuilt archive.

## Start the prebuilt demo

Use Node.js 24 or newer. From a directory containing the downloaded archive
run the following. On Windows PowerShell use `npm.cmd` and `npx.cmd`.

```sh
tar -xzf registry-worker.tar.gz
cd worker
npm ci --ignore-scripts
npm start
```

Visit http://127.0.0.1:8787/v1/search?q=math.
This uses the compiled Worker, local R2 emulation and a demo catalog.
The demo stays outside the deployment bundle. Stop with Ctrl+C.
Use the matching Moi SDK from another shell to consume a package.

```sh
export MOIL_REGISTRY=http://127.0.0.1:8787/v1
mpkg new sample
cd sample
mpkg add demo.math
mpkg fetch --offline --locked
```

In PowerShell set `$env:MOIL_REGISTRY = "http://127.0.0.1:8787/v1"`.
The example library exports `demo.math.Answer`.

## Build from source

In `worker` use Node.js 24+ and a Moi SDK with `moil` on PATH.

```sh
npm ci --ignore-scripts
npm test
npm run preview
npm run dev -- /absolute/path/to/public
```

The last argument is an exported directory with a `v1/` subtree.
The optional integration test uses `REGISTRY_FIXTURE` pointing to the
exported demo.math fixture. On Windows it also uses `MPKG_PS1` pointing
to the matching SDK's mpkg.ps1. The registry workflow supplies the Linux
fixture automatically. The build compiles `Policy.moi` into standalone
WebAssembly. The current compiler accepts scalar parameters. The JS
adapter handles HTTP, R2 streams and filtering the SDK text index. npm files configure the host tooling only.
Project manifests remain YAML inside archives. Standalone YAML paths return 404. The browser UI lives in [MoiDoks](https://github.com/moi-language/moidoks).

## Deploy a verified bundle

1. Populate R2 using the reviewed release workflow. Check that `v1/index` and the referenced objects are available.
   The Worker binds to the bucket named in `cloudflare.config.ts`.
   Rebuild after changing the binding.
2. For local deployment use `npx cf auth login`, then `npm run preview`.
   This checks the prebuilt bundle without changing traffic. To publish
   that exact bundle run `npx cf deploy --prebuilt`. From a source checkout,
   `npm run deploy` rebuilds and tests first.
3. Alternatively enable `deployWorker` in the **Moi Registry** workflow.
   Protect the `registry-production` environment and set the account ID
   variable `R2_ACCOUNT_ID` and scoped `CLOUDFLARE_API_TOKEN` secret.
   The separate `publish` input controls object uploads with its own S3
   credentials. Both inputs default to false.
4. Verify the Worker URL, then set `MOIL_REGISTRY` to its HTTPS origin
   plus `/v1`. Verify `mpkg search` and a clean locked fetch with a real
   release. A custom domain and changes to SDK defaults are separate steps.

## Limits

- Only catalog files, content-addressed source blobs and versioned archives,
  checksums and manifests are routed. A missing catalog returns 503.
  A missing package returns 404. Direct changes to catalog objects return 405.
- Search supports `/v1/search?q=math` and `/cgi-bin/search?q=math`.
  It matches case-sensitive identifier fragments and returns plain text name/version pairs.
  Search rejects indexes above 2 MiB. Downloads are streamed.
- Submission uses exact package ownership and public Git commits. Only
  reviewed releases enter the catalog. There is no self-service enrollment,
  direct upload to production or automatic rollback.
  Validate production permissions, signed uploads, monitoring, traffic
  limits, backup and restoration before announcing public availability.

Apply `0003_repository_rename.sql` after the initial grant and before updating the Worker. It only changes the reviewed mpkg repository path.
