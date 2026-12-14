import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  esbuild: { jsx: "automatic" },
  test: {
    environment: "jsdom",
    include: ["src/tests/admin-subscribers.test.tsx", "src/components/*Signup*.test.tsx", "src/lib/sender.server.test.ts", "src/components/UpdateCountdown.test.tsx", "src/components/WeeklyCalendarReminder.test.tsx", "src/components/InstallAppButton.test.tsx", "src/tests/homepage.smoke.test.tsx", "src/lib/temporary-bot-rejection-audit.test.ts"],
  },
});
