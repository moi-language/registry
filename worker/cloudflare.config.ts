import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./worker.mjs" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "moi-registry",
    compatibilityDate: "2026-12-25",
    entrypoint,
    env: { REGISTRY: bindings.r2({ name: "moil-registry" }) },
    observability: {
      enabled: true,
      redactQueryString: true,
      traces: { enabled: true, headSamplingRate: 0.01 },
    },
  },
});
