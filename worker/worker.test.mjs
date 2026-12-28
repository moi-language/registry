import { test } from "node:test";
import assert from "node:assert/strict";
import { permitted } from "./identity.mjs";
import { github, grants, submit } from "./publication.mjs";
import { start } from "./local.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("deployed Worker bundle and local R2", async t => {
  const { runtime, bucket, origin } = await start();
  t.after(() => runtime.dispose());
  const get = (path, init) => fetch(origin + path, init);
  const status = async (path, expected, init) => {
    const result = await get(path, init);
    assert.equal(result.status, expected, path);
    await result.body?.cancel();
  };
  await status("/v1/index", 503);
  await status("/v1/publish/demo.math/1.0.0/" + "a".repeat(40), 503, { method: "POST" });
  await status("/v1/publish/invalid../1.0.0/xyz", 400, { method: "POST" });
  await status("/v1/search", 503);
  await bucket.put("v1/index", "\n");
  await bucket.put("v1/index.html", "<title>Moi Registry</title>");
  await bucket.put("v1/private", "hidden");
  await status("/v1/private", 404);
  await status("/v1/index", 405, { method: "PUT", body: "changed" });
  await status("/v1/index", 405, { method: "POST" });
  for (const page of ["/", "/v1/", "/v1/index.html"]) {
    const redirect = await get(page, { redirect: "manual" });
    assert.equal(redirect.status, 302);
    assert.equal(redirect.headers.get("location"), "https://moi-language.github.io/moidoks/packages/");
  }
  const index = await get("/v1/index");
  assert.equal(await index.text(), "\n");
  assert.match(index.headers.get("etag"), /^".+"$/);
  await status("/v1/index", 304, { headers: { "If-None-Match": index.headers.get("etag") } });
  await status("/v1/index", 200, { method: "HEAD" });
  for (const file of ["v1/index.yaml", "v1/packages/demo.math/1.0.0/mpkg.yaml"]) {
    await bucket.put(file, "private");
    await status("/" + file, 404);
    await status("/" + file, 404, { method: "HEAD" });
  }
  assert.equal(await (await get("/v1/search?q=math")).text(), "");
  const first = "demo.math 1.0.0";
  const second = "demo.other 1.0.0";
  const row = name => name + " Answer " + "a".repeat(64) + "\n";
  await bucket.put("v1/index", row(first) + row(second) + row("! demo.old 1.0.0"));
  const all = await get("/v1/search");
  assert.match(all.headers.get("content-type"), /^text\/plain/);
  assert.equal(await all.text(), first + "\n" + second + "\n");
  assert.equal(await (await get("/cgi-bin/search?q=other")).text(), second + "\n");
  assert.equal(await (await get("/v1/search?q=math")).text(), first + "\n");
  for (const q of ["1", "a.", "a..b", "x&q=z", "%2f", "a".repeat(129), "moi.compiler", "mois.compiler"])
    await status("/v1/search?q=" + q, 400);
  await bucket.put("v1/index", "not a catalog");
  await status("/v1/search?q=x", 503);

  const file = "v1/.moil-" + "a".repeat(64) + "-Answer.moipkg";
  await bucket.put(file, "source");
  assert.equal(await (await get("/" + file)).text(), "source");
  const archive = "v1/packages/demo.math/1.0.0/demo.math-1.0.0.tar.gz";
  await bucket.put(archive, new Uint8Array([0, 128, 255]));
  const response = await get("/" + archive);
  assert.match(response.headers.get("cache-control"), /immutable/);
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [0,128,255]);
  for (const version of ["01.0.0", "1.0", "1.0.10000", "1.2.3.4"]) {
    const path = "v1/packages/demo.math/" + version + "/mpkg.yaml";
    await bucket.put(path, "invalid");
    await status("/" + path, 404);
  }
});

test("mpkg consumes the exported demo.math release through the Worker",
  { skip: !process.env.REGISTRY_FIXTURE }, async t => {
    const { runtime, origin } = await start(process.env.REGISTRY_FIXTURE);
    const cwd = await mkdtemp(join(tmpdir(), "mpkg-worker-"));
    t.after(async () => {
      await runtime.dispose();
      await rm(cwd, { recursive: true, force: true });
    });
    const env = { ...process.env, MOIL_REGISTRY: origin + "/v1" };
    const run = promisify(execFile);
    const client = (...args) => process.platform === "win32"
      ? run("powershell.exe", ["-NoProfile", "-File", env.MPKG_PS1, ...args], { cwd, env })
      : run("mpkg", args, { cwd, env });
    const search = await fetch(env.MOIL_REGISTRY + "/search?q=math");
    assert.match(await search.text(), /demo\.math 1\.0\.0/);
    await client("init", "sample");
    await client("add", "demo.math");
    assert.match(await readFile(join(cwd, "mpkg.yaml"), "utf8"), /demo.math: "\^1\.0\.0"/);
    await writeFile(join(cwd, "Main.moi"), "package sample\nimport demo.math.Answer\nfunc main(): int { return Answer().value() }\n");
    await client("fetch", "--offline", "--locked");
    await client("check", "--offline", "--locked");
  });


test("GitHub owner check and conditional publication queue", async t => {
  const { runtime, bucket } = await start();
  t.after(() => runtime.dispose());
  const { instance } = await WebAssembly.instantiate(await readFile("policy.wasm"));
  const owners = grants('demo.math: "123 example/math"\n');
  assert.throws(() => grants('demo: "1 a/b"\ndemo: "2 a/c"'));
  assert.throws(() => grants('demo: "1 ../x"'));
  const db = await runtime.getD1Database("IDENTITY");
  await migrate(db);
  await db.batch([
    db.prepare("INSERT INTO users(githubId) VALUES (123)"),
    db.prepare("INSERT INTO packages(name,repository) VALUES ('demo.math','example/math')"),
    db.prepare("INSERT INTO packageOwners(packageName,githubId) VALUES ('demo.math',123)"),
  ]);
  const env = { IDENTITY: db, REGISTRY: bucket, GITHUB_CLIENT_ID: "app", GITHUB_CLIENT_SECRET: "fixture" };
  const token = "gho_" + "x".repeat(36);
  const commit = "a".repeat(40);
  const identity = { app: { client_id: "app" }, scopes: [], user: { id: 123, login: "tester" } };
  const send = async (url, options) => {
    if (url === "https://api.github.com/applications/app/token") {
      assert.equal(JSON.parse(options.body).access_token, token);
      return Response.json(identity);
    }
    assert.equal(url, "https://api.github.com/repos/example/math/git/commits/" + commit);
    assert.equal(options.headers.Authorization, undefined);
    return Response.json({ sha: commit });
  };
  const post = (access = token, http = send) => submit(new Request("https://registry.example/", {
    method: "POST", headers: { Authorization: "Bearer " + access },
  }), env, instance.exports, owners, "demo.math", "1.0.0", commit, http);
  assert.equal((await post("invalid")).status, 401);
  assert.equal((await post(token, async () => new Response(null, { status: 404 }))).status, 401);
  identity.scopes = ["repo"];
  assert.equal((await post()).status, 401);
  identity.scopes = [];
  identity.app.client_id = "other";
  assert.equal((await post()).status, 401);
  identity.app.client_id = "app";
  identity.user.id = 321;
  assert.equal((await post()).status, 403);
  assert.equal((await bucket.list()).objects.length, 0);
  identity.user.id = 123;
  const revokeDuringLookup = async (url, options) => {
    if (url.includes("/repos/")) await db.prepare("UPDATE packageOwners SET revokedAt=unixepoch() WHERE githubId=123").run();
    return send(url, options);
  };
  assert.equal((await post(token, revokeDuringLookup)).status, 403);
  assert.equal((await bucket.list()).objects.length, 0);
  await db.prepare("UPDATE packageOwners SET revokedAt=NULL WHERE githubId=123").run();
  const results = await Promise.all([post(), post()]);
  assert.deepEqual(results.map(x => x.status).sort(), [202, 409]);
  const queued = await bucket.get("requests/demo.math/1.0.0/" + commit + ".txt");
  const receipt = await queued.text();
  assert.match(receipt, / 123 example\/math /);
  assert.equal(receipt.includes(token), false);
  assert.equal(await bucket.head("v1/index"), null);
  await bucket.put("v1/packages/demo.math/1.0.0/checksum.sha256", "published");
  assert.equal((await post()).status, 409);
});

async function migrate(db) {
  for (const file of ["0001_identity.sql", "0002_initial_grant.sql", "0003_repository_rename.sql"]) {
    const sql = await readFile(new URL("./migrations/" + file, import.meta.url), "utf8");
    await db.batch(sql.split(";").filter(s => s.trim()).map(s => db.prepare(s)));
  }
}

test("D1 requires exact independent approval and cannot restore revoked access", async t => {
  const { runtime } = await start();
  t.after(() => runtime.dispose());
  const db = await runtime.getD1Database("IDENTITY");
  await migrate(db);
  const reviewed = grants('mpkg: "156551050 moi-language/mpkg"\n');
  const allowed = (name = "mpkg", id = 156551050) => permitted(db, reviewed, name, id);
  assert.equal(await allowed(), true);
  assert.equal(await allowed("MPKG"), false);
  assert.equal(await allowed("mpkg", 7), false);
  assert.equal(await allowed("mpkg' OR 1=1 --"), false);
  assert.equal(await permitted(db, new Map(), "mpkg", 156551050), false);
  await db.prepare("UPDATE packages SET repository='example/other'").run();
  assert.equal(await allowed(), false);
  await db.prepare("UPDATE packages SET repository='moi-language/mpkg'").run();
  await db.prepare("UPDATE packageOwners SET revokedAt=unixepoch()").run();
  await migrate(db);
  assert.equal(await allowed(), false);
  await assert.rejects(db.prepare("INSERT INTO packageOwners(packageName,githubId) VALUES ('mpkg',7)").run());
  await assert.rejects(permitted(null, reviewed, "mpkg", 156551050));
});

test("private sessions survive D1 enrollment, renames and logout", async t => {
  const { runtime, bucket } = await start();
  t.after(() => runtime.dispose());
  const db = await runtime.getD1Database("IDENTITY");
  const sessions = await runtime.getR2Bucket("SESSIONS");
  await migrate(db);
  const env = { IDENTITY: db, SESSIONS: sessions, GITHUB_CLIENT_ID: "app", GITHUB_CLIENT_SECRET: "fixture" };
  const grant = "gho_" + "x".repeat(36);
  const user = { id: 123, login: "demo" };
  const send = async () => Response.json({ app: { client_id: "app" }, scopes: [], user });
  const call = (action, token) => github(new Request("https://example.org/", {
    method: "POST", headers: { Authorization: "Bearer " + token },
  }), env, action, send);
  const response = await call("session", grant);
  assert.equal(response.status, 200);
  const token = await response.text();
  assert.equal((await bucket.list()).objects.length, 0);
  assert.equal((await sessions.list()).objects.length, 1);
  await db.prepare("DELETE FROM users WHERE githubId=123").run();
  assert.equal(await (await call("whoami", token)).text(), "demo");
  user.login = "renamed";
  assert.equal((await call("session", grant)).status, 200);
  assert.equal(await (await call("whoami", token)).text(), "renamed");
  assert.equal(await db.prepare("SELECT count(*) AS n FROM packageOwners WHERE githubId=123").first("n"), 0);
  await db.prepare("UPDATE users SET disabled=1 WHERE githubId=123").run();
  assert.equal((await call("whoami", token)).status, 403);
  assert.equal((await call("session", grant)).status, 403);
  assert.equal((await call("logout", token)).status, 200);
  assert.equal((await call("whoami", token)).status, 401);
});
