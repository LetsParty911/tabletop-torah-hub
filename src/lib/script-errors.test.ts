import { describe, expect, it } from "vitest";
import { scriptErrorRecord } from "./script-errors";

const origin = "https://torahforthetable.com";

describe("script error records", () => {
  it("keeps the class and path, never the message or query", () => {
    const record = scriptErrorRecord(new TypeError("reader@example.com"), `${origin}/assets/a.js?x=1`, origin);
    expect(record).toEqual({ error_code: "js_error", error_type: "TypeError", script_path: "/assets/a.js" });
  });
  it("ignores extensions and other sites", () => {
    expect(scriptErrorRecord(new Error("x"), "chrome-extension://abc/x.js", origin)).toBeNull();
    expect(scriptErrorRecord(null, "https://example.com/x.js", origin)).toBeNull();
  });
  it("names a failed page chunk even without a source file", () => {
    const record = scriptErrorRecord(new TypeError("Failed to fetch dynamically imported module"), "", origin);
    expect(record?.error_code).toBe("chunk_load_failed");
  });
});
