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
  status, headers: { "Cache-Control": "no-store", "Content-Type": "application/yaml" },
});

export async function submit(request, env, policy, owners, name, version, commit, send = fetch) {
  const client = env.GITHUB_CLIENT_ID;
  const secret = env.GITHUB_CLIENT_SECRET;
  if (!client || !secret) return reply(503);
  if ((request.body !== null && request.headers.get("Content-Length") !== "0") || !/^[0-9a-f]{40}$/.test(commit)) return reply(400);
  const token = /^Bearer (gho_[A-Za-z0-9_]{20,250})$/.exec(request.headers.get("Authorization") || "");
  if (!token) return reply(401);
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "moi-registry" };
  const check = await send("https://api.github.com/applications/" + encodeURIComponent(client) + "/token", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { ...headers, "Content-Type": "application/json", Authorization: "Basic " + btoa(client + ":" + secret) },
    body: JSON.stringify({ access_token: token[1] }),
  });
  if (check.status === 404 || check.status === 422) return reply(401);
  if (!check.ok) return reply(503);
  const identity = await check.json();
  const id = identity.user?.id;
  const authenticated = identity.app?.client_id === client && Number.isSafeInteger(id) &&
    Array.isArray(identity.scopes) && identity.scopes.length === 0;
  const owner = owners.get(name);
  const allowed = policy.publicationStatus(authenticated, owner?.id === String(id), false);
  if (allowed !== 202) return reply(allowed);
  const current = await env.REGISTRY.head("v1/packages/" + name + "/" + version + "/mpkg.yaml");
  if (current) return reply(policy.publicationStatus(true, true, true));

  const source = await send("https://api.github.com/repos/" + owner.repository + "/git/commits/" + commit, {
    headers, redirect: "error", signal: AbortSignal.timeout(10000),
  });
  if (source.status === 404 || source.status === 422) return reply(400);
  if (!source.ok) return reply(503);
  if ((await source.json()).sha !== commit) return reply(400);
  const receipt = "formatVersion: 1\npackage: " + name + "\nversion: " + version +
    '\nownerId: "' + id + '"\nrepository: ' + owner.repository + '\ncommit: "' + commit + '"\n';
  const key = "requests/" + name + "/" + version + "/" + commit + ".yaml";
  const created = await env.REGISTRY.put(key, receipt, {
    onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "application/yaml" },
  });
  return created ? reply(202, receipt) : reply(409);
}
