import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Runs every test file in the repository. Server handlers are not transformed
// into framework RPC stubs, and `bun:test` imports resolve to vitest.
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "bun:test": fileURLToPath(new URL("./node_modules/vitest/dist/index.js", import.meta.url)),
    },
  },
  esbuild: { jsx: "automatic" },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}", "tools/**/*.test.ts"],
  },
});
