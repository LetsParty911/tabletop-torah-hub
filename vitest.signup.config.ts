import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  esbuild: { jsx: "automatic" },
  test: {
    environment: "jsdom",
    // Greeting tests assert New York wall-clock times; pin the zone so UTC CI runners and other machines agree.
    env: { TZ: "America/New_York" },
    include: ["src/components/CoordinatedCta.test.tsx", "src/tests/admin-subscribers.test.tsx", "src/components/*Signup*.test.tsx", "src/lib/sender.server.test.ts", "src/components/UpdateCountdown.test.tsx", "src/tests/homepage.smoke.test.tsx", "src/components/PersonalWelcome.isolated.test.tsx", "src/lib/personal-welcome.test.ts", "src/lib/shabbos-table.test.ts", "src/lib/temporary-bot-rejection-audit.test.ts", "src/lib/subscribe-response.test.ts", "src/lib/unsubscribe.server.test.ts"],
  },
});
