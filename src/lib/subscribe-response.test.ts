import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { publicSubscribeSuccess } from "./subscribe-response";

describe("public signup response", () => {
  it("answers a previously unsubscribed address exactly like an already subscribed one", () => {
    expect(publicSubscribeSuccess("previously_unsubscribed")).toEqual(
      publicSubscribeSuccess("already_subscribed"),
    );
  });

  it("never tells the browser that an address unsubscribed", () => {
    const src = readFileSync("src/integrations/supabase/api.functions.ts", "utf8");
    const start = src.indexOf("export const subscribeEmail");
    const handler = src.slice(start, src.indexOf("// ---------- Public: active subscriber count"));
    expect(start).toBeGreaterThan(-1);
    expect(handler).toContain('publicSubscribeSuccess("previously_unsubscribed")');
    expect(handler).not.toMatch(/error:\s*"[^"]*unsubscrib/i);
  });
});
