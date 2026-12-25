// Exercise the cf build output with workerd and an isolated, in-memory R2.
import { Miniflare } from "miniflare";
import { readFile, readdir } from "node:fs/promises";
import { resolve, sep } from "node:path";

export async function start(directory, port = 0) {
  const output = resolve(".cloudflare/output/v1/workers/default");
  const config = JSON.parse(await readFile(resolve(output, "worker.config.json"), "utf8"));
  const root = resolve(output, "bundle");
  const { mainModule, modules } = config.manifest;
  const manifest = { mainModule, modulesRoot: root, modules: {} };
  for (const [path, { type }] of Object.entries({ ...modules, [mainModule]: { type: "esm" } })) {
    const contents = await readFile(resolve(root, path), type === "esm" ? "utf8" : null);
    manifest.modules[path] = { type, contents };
  }
  const runtime = new Miniflare({
    host: "127.0.0.1", port, enableDevRegistry: false,
    workers: [{ config: { ...config, manifest } }],
  });
  try {
    const bucket = await runtime.getR2Bucket("REGISTRY");
    if (directory) {
      const tree = resolve(directory, "v1");
      for (const file of await readdir(tree, { recursive: true, withFileTypes: true })) {
        if (!file.isFile()) continue;
        const path = resolve(file.parentPath, file.name);
        const key = "v1/" + path.slice(tree.length + 1).split(sep).join("/");
        await bucket.put(key, await readFile(path));
      }
    }
    return { runtime, bucket, origin: (await runtime.ready).origin };
  } catch (error) {
    await runtime.dispose();
    throw error;
  }
}

if (import.meta.main) {
  if (!process.argv[2]) throw new Error("Pass the exported directory containing v1/");
  const { runtime, origin } = await start(process.argv[2], 8787);
  console.log("Moi Registry " + origin + "/v1/");
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => runtime.dispose());
  }
}
