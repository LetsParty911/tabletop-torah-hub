// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, cloudflare (build-only),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... } }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";

// The share-image engines (see src/lib/og-wasm-modules.server.ts) must reach
// the published build as precompiled modules: the hosting runtime refuses to
// compile engine bytes at request time. The app's server code is built first
// ("ssr") and then packaged for hosting ("nitro"). Step one leaves the two
// engine imports untouched; step two copies each engine file into the package
// and points the import at it, so the runtime loads it as a ready module.
// No top-level await is generated: that would stall every request.
const WASM_MODULE_QUERY = ".wasm?module";
const WASM_PASSTHROUGH_SUFFIX = ".wasm.tftt-module";
const WASM_PLACEHOLDER = /tftt-wasm:([A-Za-z0-9_-]+):/g;

const WASM_UNAVAILABLE_ID = "\0tftt-wasm-unavailable";

function packagesAsSingleFile(output: unknown): boolean {
  if (process.env["LOVABLE_NITRO_PRESET"] === "lovable-fetch-bundle") return true;
  const outputs = Array.isArray(output) ? output : [output];
  return outputs.some(
    (o) => typeof o === "object" && o !== null && (o as { inlineDynamicImports?: unknown }).inlineDynamicImports === true,
  );
}

function bundledWasmModules(): Plugin {
  // Engine files seen while packaging: placeholder key -> packaged file.
  const engines = new Map<string, { fileName: string; bytes: Buffer }>();
  return {
    name: "tftt-bundled-wasm-modules",
    enforce: "pre",
    apply: "build",
    resolveId: {
      order: "pre",
      async handler(source, importer, options) {
        const env = this.environment.name;
        if (env === "ssr" && source.endsWith(WASM_MODULE_QUERY)) {
          const resolved = await this.resolve(source.slice(0, -"?module".length), importer, {
            ...options,
            skipSelf: true,
          });
          if (!resolved) return null;
          return { id: resolved.id.slice(0, -".wasm".length) + WASM_PASSTHROUGH_SUFFIX, external: true };
        }
        if (env === "nitro" && source.endsWith(WASM_PASSTHROUGH_SUFFIX)) {
          // A single-file package cannot carry separate engine files, and a
          // missing engine there would stop the whole site from starting.
          // Hand the share-image route "no engine" instead: it then serves
          // the generic image, exactly as before this change.
          if (packagesAsSingleFile(this.environment.config.build.rollupOptions.output)) {
            return WASM_UNAVAILABLE_ID;
          }
          const file = source.slice(0, -WASM_PASSTHROUGH_SUFFIX.length) + ".wasm";
          const bytes = readFileSync(file);
          const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
          const key = `${basename(file, ".wasm").replace(/[^A-Za-z0-9_-]/g, "_")}-${hash}`;
          engines.set(key, { fileName: `wasm/${key}.wasm`, bytes });
          return { id: `tftt-wasm:${key}:`, external: true };
        }
        return null;
      },
    },
    load(id) {
      return id === WASM_UNAVAILABLE_ID ? "export default null;" : null;
    },
    renderChunk(code, chunk) {
      if (this.environment.name !== "nitro" || !code.includes("tftt-wasm:")) return null;
      return code.replace(WASM_PLACEHOLDER, (match, key: string) => {
        const engine = engines.get(key);
        if (!engine) return match;
        const target = relative(dirname(chunk.fileName), engine.fileName).split("\\").join("/");
        return target.startsWith(".") ? target : "./" + target;
      });
    },
    writeBundle(options) {
      if (this.environment.name !== "nitro" || !options.dir) return;
      for (const engine of engines.values()) {
        const target = join(options.dir, engine.fileName);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, engine.bytes);
      }
    },
  };
}

// __BUILD_ID__ rotates on every build so the service worker cache version
// changes automatically without hand-bumping it.
export default defineConfig({
  vite: {
    plugins: [bundledWasmModules()],
    define: {
      // These are public browser connection values, not private credentials.
      // Keep a build fallback here because production deploys have occasionally
      // omitted the VITE_* bindings even while Lovable Cloud remains connected.
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(
        process.env["VITE_SUPABASE_URL"] || "https://hswtiwgoiphayppuytag.supabase.co",
      ),
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": JSON.stringify(
        process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
          "sb_publishable_46EqBeUkVeXXwySQDqYTxw_b2mOXPqt",
      ),
      __BUILD_ID__: JSON.stringify(
        process.env["CF_PAGES_COMMIT_SHA"] ||
          process.env["GIT_COMMIT_SHA"] ||
          Date.now().toString(36),
      ),
    },
  },
});
