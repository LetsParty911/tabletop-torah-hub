import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { playwright } from "@vitest/browser-playwright";

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
