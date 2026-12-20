import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const shim = (name: string) => here("./shims/" + name);
if (process.env.VERCEL && (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "codex/isolated-review-dec20")) {
  throw new Error("Isolated fixture build is allowed only on its designated preview branch");
}
export default defineConfig({
  root: here("./"), publicDir: false, envPrefix: "ISOLATED_FIXTURE_",
  plugins: [react(), tailwindcss(), {
    name: "reject-real-integrations",
    enforce: "pre",
    resolveId(id) {
      if (/\.server(?:\.ts)?$|@tanstack\/react-start|@supabase\/|@lovable\.dev\/|\/integrations\/supabase\/(?:client|ext)/.test(id)) {
        throw new Error("Unexpected live integration in isolated fixture: " + id);
      }
    },
  }],
  resolve: { alias: [
    { find: /^@tanstack\/react-router$/, replacement: shim("router.tsx") },
    { find: /^@\/integrations\/supabase\/api\.functions$/, replacement: shim("api.ts") },
    { find: /^@\/integrations\/supabase\/item-page\.functions$/, replacement: shim("item.ts") },
    { find: /^@\/integrations\/supabase\/progress-visibility\.functions$/, replacement: shim("progress.ts") },
    { find: /^@\/lib\/hidden-gems\.functions$/, replacement: shim("hidden.ts") },
    { find: /^@\/lib\/hebcal$/, replacement: shim("hebcal.ts") },
    { find: /^@\/lib\/analytics$/, replacement: shim("analytics.ts") },
    { find: /^@\/lib\/first-party-analytics$/, replacement: shim("analytics.ts") },
    { find: /^@\/lib\/site-url$/, replacement: shim("site-url.ts") },
    { find: /^@\/data\/vorts$/, replacement: shim("vorts.ts") },
    { find: "@", replacement: here("../src") },
  ] },
  build: { outDir: here("../isolated-preview-dist"), emptyOutDir: true },
});