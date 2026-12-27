import { identify, permitted } from "./identity.mjs";
// Access tokens never go to R2. GitHub checks that the token was issued
// specifically for this OAuth application. Only public commits are eligible.
export function grants(yaml) {
  const result = new Map();
  for (const line of yaml.split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;
    const match = /^([a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*): "([1-9]\d{0,15}) ([a-zA-Z0-9-]+\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)"$/.exec(line);
    if (!match || result.has(match[1])) throw new Error("Invalid package owner configuration");
    result.set(match[1], { id: match[2], repository: match[3] });
  }
  return result;
}

const reply = (status, body = null) => new Response(body, {
  status,
  headers: {
    "Cache-Control": "no-store",
    "Content-Type": "text/plain"
  }
});
export async function submit(request, env, policy, owners, name, version, commit, send = fetch) {
  const client = env.GITHUB_CLIENT_ID;
  const secret = env.GITHUB_CLIENT_SECRET;
  if (!client || !secret) return reply(503);
  if (request.body !== null && request.headers.get("Content-Length") !== "0" || !/^[0-9a-f]{40}$/.test(commit)) return reply(400);
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "moi-registry"
  };
  const bearer = request.headers.get("Authorization") || "";
  const token = /^Bearer (gho_[A-Za-z0-9_]{20,250})$/.exec(bearer);
  const user = token ? await verify(token[1], client, secret, send) : await session(request, env);
  if (!user) return reply(401);
  if (!validLogin(user.login)) return reply(401);
  const id = user.id;
  if (!await identify(env.IDENTITY, user, !!token)) return reply(403);
  const owner = owners.get(name);
  const allowed = policy.publicationStatus(true, await permitted(env.IDENTITY, owners, name, id), false);
  if (allowed !== 202) return reply(allowed);
  if (await env.REGISTRY.head("v1/packages/" + name + "/" + version + "/checksum.sha256")) return reply(policy.publicationStatus(true, true, true));
  const source = await send("https://api.github.com/repos/" + owner.repository + "/git/commits/" + commit, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(1e4)
  });
  if (source.status === 404 || source.status === 422) return reply(400);
  if (!source.ok) return reply(503);
  if ((await source.json()).sha !== commit) return reply(400);
  // A grant or session can be revoked during the upstream lookup.
  if (!token && !await session(request, env)) return reply(401);
  if (!await permitted(env.IDENTITY, owners, name, id)) return reply(403);
  const receipt = [
    "v1",
    name,
    version,
    id,
    owner.repository,
    commit
  ].join(" ") + "\n";
  const key = "requests/" + name + "/" + version + "/" + commit + ".txt";
  return await env.REGISTRY.put(key, receipt, {
    onlyIf: { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: "text/plain" }
  }) ? reply(202) : reply(409);
}
async function verify(token, client, secret, send) {
  const check = await send("https://api.github.com/applications/" + encodeURIComponent(client) + "/token", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(1e4),
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "moi-registry",
      "Content-Type": "application/json",
      Authorization: "Basic " + btoa(client + ":" + secret)
    },
    body: JSON.stringify({ access_token: token })
  });
  if (check.status === 404 || check.status === 422) return null;
  if (!check.ok) throw new Error("GitHub unavailable");
  const identity = await check.json();
  const id = identity.user?.id;
  return identity.app?.client_id === client && Number.isSafeInteger(id) && Array.isArray(identity.scopes) && identity.scopes.length === 0 && id > 0 ? identity.user : null;
}
const lifetime = 864e5;
const validLogin = (login) => typeof login === "string" && /^[a-zA-Z0-9-]{1,39}$/.test(login);
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
async function sessionKey(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return "sessions/" + hex(new Uint8Array(digest));
}
async function session(request, env) {
  const match = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("Authorization") || "");
  if (!match) return null;
  const path = await sessionKey(match[1]);
  const record = await env.SESSIONS.get(path);
  if (!record) return null;
  const user = await record.json();
  if (user.app !== env.GITHUB_CLIENT_ID || !Number.isSafeInteger(user.id) || user.id <= 0 || !validLogin(user.login) || !Number.isSafeInteger(user.expires) || user.expires <= Date.now()) return null;
  return {
    ...user,
    path
  };
}
export async function github(request, env, action, send = fetch) {
  const client = env.GITHUB_CLIENT_ID;
  const secret = env.GITHUB_CLIENT_SECRET;
  if (!client || !secret) return reply(503);
  if (action === "whoami" || action === "logout") {
    if (request.body !== null && request.headers.get("Content-Length") !== "0") return reply(400);
    const user = await session(request, env);
    if (!user) return reply(401);
    if (action === "whoami") {
      const account = await identify(env.IDENTITY, user, false);
      return account ? reply(200, account.login) : reply(403);
    }
    await env.SESSIONS.delete(user.path);
    return reply(200);
  }
  if (action === "client") return (await send("https://api.github.com/", {
    headers: { "User-Agent": "moi-registry" },
    redirect: "error",
    signal: AbortSignal.timeout(1e4)
  })).ok ? reply(200, client) : reply(503, "github_verification_unavailable");
  if (action === "session") {
    const match = /^Bearer (gho_[A-Za-z0-9_]{20,250})$/.exec(request.headers.get("Authorization") || "");
    if (!match) return reply(401);
    return issueSession(env, match[1], send);
  }
  if (action !== "device" && action !== "poll") return reply(404);
  const poll = action === "poll";
  const params = { client_id: client };
  if (!poll && (request.headers.get("Content-Length") !== "5" || await request.text() !== "start")) return reply(400);
  if (poll) {
    if (request.headers.get("Content-Length") !== "40") return reply(400);
    params.device_code = await request.text();
    if (!/^[a-zA-Z0-9_-]{40}$/.test(params.device_code)) return reply(400);
    params.grant_type = "urn:ietf:params:oauth:grant-type:device_code";
  }
  const response = await send("https://github.com/login/" + (poll ? "oauth/access_token" : "device/code"), {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(1e4),
    headers: {
      Accept: "application/json",
      "User-Agent": "moi-registry",
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams(params).toString()
  });
  if (!response.ok) return reply(503, "github_http_" + response.status);
  const data = await response.json().catch(() => null);
  if (!data) return reply(503, "github_invalid_response");
  if ([
    "device_flow_disabled",
    "incorrect_client_credentials",
    "unsupported_grant_type"
  ].includes(data.error)) return reply(503, data.error);
  if (!poll) {
    if (!/^[a-zA-Z0-9_-]{40}$/.test(data.device_code)) return reply(503, "github_invalid_device_code");
    if (!/^[A-Z0-9-]{6,16}$/.test(data.user_code)) return reply(503, "github_invalid_user_code");
    if (!Number.isInteger(data.interval) || data.interval < 1 || data.interval > 60 || !Number.isInteger(data.expires_in) || data.expires_in < 1 || data.expires_in > 1800) return reply(503, "github_invalid_interval");
    return reply(200, [
      data.device_code,
      data.user_code,
      data.interval,
      data.expires_in
    ].join(" "));
  }
  if ([
    "authorization_pending",
    "slow_down",
    "access_denied",
    "expired_token"
  ].includes(data.error)) return reply(200, data.error);
  if (data.error || data.token_type !== "bearer" || data.scope !== "" || !/^gho_[A-Za-z0-9_]{20,250}$/.test(data.access_token)) return reply(401);
  return issueSession(env, data.access_token, send);
}
async function issueSession(env, access, send) {
  const client = env.GITHUB_CLIENT_ID;
  const user = await verify(access, client, env.GITHUB_CLIENT_SECRET, send);
  if (!user || !validLogin(user.login)) return reply(401);
  if (!await identify(env.IDENTITY, user, true)) return reply(403);
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const record = {
    app: client,
    id: user.id,
    login: user.login,
    expires: Date.now() + lifetime
  };
  return await env.SESSIONS.put(await sessionKey(token), JSON.stringify(record), { onlyIf: { etagDoesNotMatch: "*" } }) ? reply(200, token) : reply(503);
}
