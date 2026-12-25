import ownerConfig from "./owners.yaml?raw";
import { grants, submit } from "./publication.mjs";
import policyModule from "./policy.wasm";

// No per-request state in the module. Policy.moi is a pure scalar Wasm module.
const owners = grants(ownerConfig);
const policy = new WebAssembly.Instance(policyModule).exports;
const yaml = "application/yaml; charset=utf-8";
const binary = "application/octet-stream";
const header = "formatVersion: 1\npackages:";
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
    !/^(?:mois\.compiler|moilang\.library)(?:\.|$)/.test(name);
}

// Never expose arbitrary bucket keys, directory listings or the staging area.
function route(path) {
  if (path === "/v1/" || path === "/v1/index.html")
    return ["v1/index.html", "text/html; charset=utf-8", noCache];
  if (path === "/v1/index") return ["v1/index", binary, noCache];
  if (path === "/v1/index.yaml") return ["v1/index.yaml", yaml, noCache];
  if (/^\/v1\/\.moil-[a-f0-9]{64}-[A-Za-z_][A-Za-z0-9_]{0,95}\.moipkg$/.test(path))
    return [path.slice(1), binary, immutable];

  const parts = path.split("/");
  if (parts.length !== 6 || parts[1] !== "v1" || parts[2] !== "packages") return;
  const [, , , name, version, file] = parts;
  if (!validName(name) || !valid(version, policy.versionStep, policy.completeVersion)) return;
  if (file === "mpkg.yaml") return [path.slice(1), yaml, immutable];
  if (file === "checksum.sha256") return [path.slice(1), "text/plain", immutable];
  if (file === name + "-" + version + ".tar.gz") return [path.slice(1), "application/gzip", immutable];
}

function failure(status) {
  const headers = { "Cache-Control": "no-store" };
  if (status === 405) headers.Allow = "GET, HEAD";
  return new Response(null, { status, headers });
}

// Filter only the canonical document emitted by Registry.render in Main.moi.
// Retain each complete YAML entry, including every export and its digest.
async function search(bucket, query, head) {
  if (query && !validName(query)) return failure(400);
  const object = await bucket.get("v1/index.yaml");
  if (!object || object.size > 8 * 1024 * 1024) return failure(503);
  const document = await object.text();
  const separator = '\n  - name: "';
  const [prefix, ...entries] = document.split(separator);
  if (document !== header + " []\n" && (prefix !== header || !entries.length)) return failure(503);
  let result = "";
  for (const entry of entries) {
    const end = entry.indexOf('"\n');
    const name = entry.slice(0, end);
    if (end < 1 || !validName(name)) return failure(503);
    if (name.includes(query)) result += separator + entry;
  }
  if (result && !result.endsWith("\n")) result += "\n";
  return new Response(head ? null : header + (result || " []\n"), {
    headers: { "Content-Type": yaml, "Cache-Control": "no-store" },
  });
}

export default {
  async fetch(request, env) {
    const head = request.method === "HEAD";
    const { pathname, search: raw } = new URL(request.url);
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
    if (pathname === "/" || pathname === "/v1")
      return new Response(null, { status: 308, headers: { Location: "/v1/" } });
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
