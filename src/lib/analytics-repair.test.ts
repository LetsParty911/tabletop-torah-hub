// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cleanErrorText } from "./first-party-analytics";

const read = (file: string) => readFileSync(file, "utf8");

describe("event names", () => {
  it("accepts on the server every name the browser can send", () => {
    const names = (text: string) => [...text.matchAll(/"([a-z_0-9]+)"/g)].map((m) => m[1]!);
    const client = read("src/lib/first-party-analytics.ts").split("export type FpEventName =")[1]!.split(";")[0]!;
    const song = read("src/lib/song-tracker.ts").split("export type SongEventName =")[1]!.split(";")[0]!;
    const server = read("src/routes/api/events.ts").split("ALLOWED_EVENTS = new Set([")[1]!.split("]);")[0]!;
    const allowed = new Set(names(server));
    expect([...names(client), ...names(song)].filter((name) => !allowed.has(name))).toEqual([]);
  });
});

describe("script error text", () => {
  it("drops addresses, emails, query strings and ids", () => {
    const cleaned = cleanErrorText(
      "Failed https://x.test/a?token=abc for a@b.com at /p?k=1 blob:https://x.test/dfe9d4e2-958c-4814-866e-d07b94c07a09",
    );
    expect(cleaned).not.toMatch(/token|a@b\.com|k=1|dfe9d4e2/);
  });
});
