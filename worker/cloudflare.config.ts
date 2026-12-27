import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./worker.mjs" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "moi-registry",
    compatibilityDate: "2026-12-25",
    entrypoint,
    compatibilityFlags: ["global_fetch_strictly_public"],
    env: {
      REGISTRY: bindings.r2({ name: "moil-registry" }),
      SESSIONS: bindings.r2({ name: "moil-registry-sessions" }),
      IDENTITY: bindings.d1({ name: "moil-registry-identity" }),
    },
    observability: {
      enabled: true,
      redactQueryString: true,
      traces: { enabled: true, headSamplingRate: 0.01 },
    },
  },
});
