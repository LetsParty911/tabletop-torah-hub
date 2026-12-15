import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { playwright } from "@vitest/browser-playwright";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // This is a client-only fixture. Do not let Vite's dependency scanner
  // traverse the mocked TanStack Start server graph (its virtual server entry
  // points exist only when building the full application).
  optimizeDeps: {
    noDiscovery: true,
    include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "@testing-library/react"],
    exclude: ["@tanstack/react-start", "@tanstack/react-start/server", "@tanstack/start-server-core"],
  },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/tests/homepage.browser-qa.test.tsx"],
    testTimeout: 30000,
    browser: {
      enabled: true, provider: playwright(), headless: true,
      instances: [{ browser: "chromium" }],
      screenshotFailures: false,
    },
  },
});
