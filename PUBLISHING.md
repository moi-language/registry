# Owner-authorized publication

The serverless publishing path accepts public Git commit references. The
Worker authenticates the account and writes a review receipt. An accepted
request does not modify a public release or the download index. The Linux
CGI and the existing native mpkg protocol are unchanged.

## Registry identity and ownership

Only the Worker has the private D1 binding `IDENTITY`. Clients use the HTTPS
registry. Anonymous reads do not require D1. The Worker checks a zero-scope
grant against its GitHub application and uses the numeric GitHub ID as the
account key. A login is display data and can change. Never store GitHub
tokens, session secrets, email addresses or request headers in D1.

The private `SESSIONS` R2 bucket must be distinct from `REGISTRY`, with
public access disabled. A random 256-bit session expires after 24 hours.
Only a SHA-256 lookup key and the validated identity, application and expiry
are stored there. Existing sessions enroll their identity on first use.
Logout deletes the private record even if the user is suspended. Do not
delete suspended users, as an unexpired session can recreate a missing row.

For the official deployment, create the named D1 database without read
replication. Apply `worker/migrations/0001_identity.sql` and then
`0002_initial_grant.sql` once using an authorized administrator account.
The second file contains the reviewed official grant. Forks must substitute
their own reviewed configuration and deployment names before provisioning.
Compare active rows with `worker/owners.yaml` before rollout. Never grant
database management credentials to package maintainers or untrusted CI.

A submission requires matching package, repository and numeric owner in
both D1 and the reviewed file. The Worker checks again after GitHub commit
verification. There is no public ownership endpoint or automatic first
claim. To suspend an account set `users.disabled = 1`. To revoke a grant,
set `packageOwners.revokedAt = unixepoch()` for the exact package and ID.
Remove the reviewed entry too and discard pending requests before offline
review. D1 and R2 do not share a transaction. Offline review checks the
reviewed file, so revocation alone does not recall already queued receipts.
If D1 is unavailable, stop accepting submissions and keep public reads
available. Never roll back to a version missing current revocations.

This design follows the separation of [npm maintainers](https://docs.npmjs.com/cli/v11/commands/npm-owner/)
and [staged review](https://docs.npmjs.com/trusted-publishers/). It does not
implement npm's publishing 2FA or trusted OIDC publishers. Device sign-in
does not establish that a second factor was used.

## Registry administrator

1. Create a dedicated GitHub OAuth App with device flow enabled. Request
   no scopes. Do not reuse a personal access token or a general-purpose
   GitHub CLI token. See [device authorization](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)
   and [checking a token](https://docs.github.com/en/rest/apps/oauth-applications#check-a-token).
2. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` as encrypted Worker
   secrets. Share only the client ID with publishers. Without these settings
   submissions fail closed with HTTP 503 and downloads remain available.
3. Verify the user's stable numeric GitHub account ID and control of the
   public source repository. Approve each exact package name separately by
   reviewing an entry in `worker/owners.yaml`. Use a single line such as
   `demo.math: "1234567 example/math"`. The example is fictional. Record the same reviewed grant in D1. Rebuild and deploy after grant changes.
4. Configure traffic limits for the publication route and limit logging.
   The R2 bucket must accept writes only from the trusted Worker and
   production publisher. The plain text receipt prefix is public and contains only
   package name, version, numeric account ID, repository and commit.
   Do not submit confidential information or private repositories.

## Publisher

Commit the exact `mpkg.yaml` and exported .moi files at the root of the
approved public repository. The manifest must use the registered
rootPackage, the requested version and the default source directory.
Use Node.js 24+ in the worker directory, with the real HTTPS endpoint
and the dedicated app ID provided by the registry administrator.

```sh
export MOIL_REGISTRY=https://registry.example.org/v1
export GITHUB_CLIENT_ID=your_client_id
node submit.mjs demo.math 1.0.0 "$commit"
```

Check the host before authorizing the app. The helper polls GitHub at
the device flow interval and keeps the token only in process memory. It
sends an empty POST to `/v1/publish/<package>/<version>/<40-hex-commit>`
with the Bearer token. The Worker checks the issuing app and numeric
owner, verifies the public commit and conditionally creates a receipt.
HTTP 202 means queued for review. 401 indicates invalid authentication,
403 the wrong owner and 409 a repeated request or published release.
The SDK's raw `mpkg publish` is a different protocol.

## Reviewer

On a trusted machine with the matching SDK, use the Registry checkout
and the image from the build guide. Supply a new six-digit publication
sequence. Set `MOI_RECEIPT_BASE` only to a trusted HTTPS object origin
you administer. The default is the project's development R2 origin.
The Worker routes do not expose the private review interface.

```sh
bash review.sh build/registry/registry.mlbc demo.math 1.0.0 "$commit" 000001
```

The Moi validator rechecks the receipt against the current grant. Git
reads the exact commit without checking out the repository or running
package scripts. Only regular top-level source files and the manifest
are copied. The script verifies the manifest, builds a candidate catalog
and rejects duplicates before writing the proposed release directory.
Review the sources, receipt, dependencies and license in a pull request.
Only merge approved releases. Run the separate protected R2 publication
workflow for the reviewed revision. Revoke grants by removing them and
redeploying. A previously published version remains immutable.

The offline tests simulate GitHub, exercise competing R2 requests and
review a real local Git commit. No production OAuth app, package owner
or live write is configured by these tests.
