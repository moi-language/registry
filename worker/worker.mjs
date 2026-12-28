import ownerConfig from "./owners.yaml?raw";
import { github, grants, submit } from "./publication.mjs";
import policyModule from "./policy.wasm";

// No per-request state in the module. Policy.moi is a pure scalar Wasm module.
const owners = grants(ownerConfig);
const policy = new WebAssembly.Instance(policyModule).exports;
const binary = "application/octet-stream";
const noCache = "no-cache";
const immutable = "public, max-age=31536000, immutable";

function valid(text, step, complete) {
  let state = 0;
  for (let i = 0; i < text.length; i++) {
    state = step(state, text.charCodeAt(i));
    if (state < 0) return false;
  }
  return complete(state) === 1;
}

function validName(name) {
  return valid(name, policy.nameStep, policy.completeName) &&
    !/^(?:moi[s]?\.compiler|moilang\.library)(?:\.|$)/.test(name);
}

// Never expose arbitrary bucket keys, directory listings or the staging area.
function route(path) {
  if (path === "/v1/index") return ["v1/index", binary, noCache];
  if (/^\/v1\/\.moil-[a-f0-9]{64}-[A-Za-z_][A-Za-z0-9_]{0,95}\.moipkg$/.test(path))
    return [path.slice(1), binary, immutable];

  const parts = path.split("/");
  if (parts.length !== 6 || parts[1] !== "v1" || parts[2] !== "packages") return;
  const [, , , name, version, file] = parts;
  if (!validName(name) || !valid(version, policy.versionStep, policy.completeVersion)) return;
  if (file === "checksum.sha256") return [path.slice(1), "text/plain", immutable];
  if (file === name + "-" + version + ".tar.gz") return [path.slice(1), "application/gzip", immutable];
}

function failure(status) {
  const headers = { "Cache-Control": "no-store" };
  if (status === 405) headers.Allow = "GET, HEAD";
  return new Response(null, { status, headers });
}

// Use the same release list as mpkg. Never return manifests or withdrawn versions.
async function search(bucket, query, head) {
  if (query && !validName(query)) return failure(400);
  const object = await bucket.get("v1/index");
  if (!object || object.size > 2097152) return failure(503);
  const results = [];
  for (const row of (await object.text()).split("\n")) {
    if (!row || row.startsWith("! ")) continue;
    const [name, version, symbols, hashes] = row.split(" ");
    if (!validName(name) || !version || !symbols || !hashes ||
        !valid(version, policy.versionStep, policy.completeVersion)) return failure(503);
    if (name.includes(query)) results.push(name + " " + version + "\n");
  }
  return new Response(head ? null : results.join(""), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export default {
  async fetch(request, env) {
    const head = request.method === "HEAD";
    const { pathname, search: raw } = new URL(request.url);
    if (pathname.startsWith("/v1/github/")) {
      if (request.method !== "POST" || raw) return failure(400);
      try {
        const action = pathname.slice(11);
        // Use the same Worker's provider hostname for device flow. Never relay
        // caller headers, session credentials, custom origins or redirects.
        if (new URL(request.url).hostname === "mpkg.aggitech.com" && ["device", "poll", "client"].includes(action)) {
          const size = action === "device" ? 5 : action === "poll" ? 40 : 0;
          if ((request.headers.get("Content-Length") || "0") !== String(size)) return failure(400);
          const body = size ? await request.text() : "";
          if ((action === "device" && body !== "start") ||
              (action === "poll" && !/^[a-zA-Z0-9_-]{40}$/.test(body))) return failure(400);
          return await fetch("https://moi-registry.tight-dawn-df50.workers.dev/v1/github/" + action, {
            method: "POST", body, redirect: "error", signal: AbortSignal.timeout(20000),
          });
        }
        return await github(request, env, action);
      } catch {
        return failure(503);
      }
    }
    if (request.method === "POST" && pathname.startsWith("/v1/publish/")) {
      const parts = pathname.split("/");
      const [, , , name, version, commit] = parts;
      if (parts.length !== 6 || raw || !validName(name) ||
          !valid(version, policy.versionStep, policy.completeVersion)) return failure(400);
      try {
        return await submit(request, env, policy, owners, name, version, commit);
      } catch {
        console.error({ event: "publication_unavailable" });
        return failure(503);
      }
    }
    if (!head && request.method !== "GET") return failure(405);
    if (["/", "/v1", "/v1/", "/v1/index.html"].includes(pathname))
      return new Response(null, { status: 302, headers: {
        Location: "https://moi-language.github.io/moidoks/packages/", "Cache-Control": "no-cache",
      }});
    try {
      if (pathname === "/v1/search" || pathname === "/cgi-bin/search") {
        if (raw && !raw.startsWith("?q=")) return failure(400);
        return await search(env.REGISTRY, raw.slice(3), head);
      }
      const target = route(pathname);
      if (!target) return failure(404);
      const [key, type, cache] = target;
      const object = head ? await env.REGISTRY.head(key) : await env.REGISTRY.get(key);
      const tags = request.headers.get("If-None-Match")?.split(",") ?? [];
      const unchanged = object && tags.some(tag => tag.trim() === "*" ||
        tag.trim().replace(/^W\//, "") === object.httpEtag);
      const status = policy.responseStatus(cache === noCache, !!object, !!unchanged);
      if (!object) return failure(status);
      const headers = {
        "Content-Type": type, "Cache-Control": cache, "ETag": object.httpEtag,
        "X-Content-Type-Options": "nosniff",
      };
      if (status === 304) {
        if (!head) await object.body.cancel();
        return new Response(null, { status, headers });
      }
      headers["Content-Length"] = String(object.size);
      return new Response(head ? null : object.body, { status, headers });
    } catch (error) {
      console.error({ event: "registry_read_failed", type: error.name });
      return failure(503);
    }
  },
};
