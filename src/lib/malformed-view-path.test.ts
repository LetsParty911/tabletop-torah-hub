import { describe, expect, it } from "vitest";
import { isMalformedViewPath, isSitemapGluedViewPath } from "./malformed-view-path";

const ID = "f650a03e-fd8c-4731-b74e-72adcefa0877";

describe("P36b broken /view/ addresses", () => {
  it("accepts real publication addresses", () => {
    for (const p of [
      `/view/${ID}`,
      `/view/${ID}/`,
      `/view/${ID}/pdf`,
      `/view/${ID}/download`,
      `/view/${ID.toUpperCase()}`,
      `/view/${ID}?utm_source=x`,
      `/view/${ID}#top`,
    ]) {
      expect(isMalformedViewPath(p), p).toBe(false);
      expect(isSitemapGluedViewPath(p), p).toBe(false);
    }
  });

  it("flags the sitemap-crawler glue seen in the 1 Jan alerts", () => {
    for (const p of [
      `/view/${ID}2026-09-03weekly0.6`,
      `/view/${ID}2026-12-31monthly0.8`,
      `/view/${ID}2026-09-03T10:00:00+00:00weekly0.6`,
      `/view/${ID}weekly0.6`,
      `/view/${ID}2026-09-03`,
      `/view/${ID}2026-09-03weekly1.0`,
    ]) {
      expect(isMalformedViewPath(p), p).toBe(true);
      expect(isSitemapGluedViewPath(p), p).toBe(true);
    }
  });

  it("flags other non-UUID /view/ addresses, but not as the sitemap signature", () => {
    for (const p of [
      "/view/abc",
      "/view/",
      "/view",
      `/view/${ID}/extra`,
      `/view/${ID.slice(0, -1)}`,
      `/view/${ID}x`,
    ]) {
      expect(isMalformedViewPath(p), p).toBe(true);
      expect(isSitemapGluedViewPath(p), p).toBe(false);
    }
  });

  it("leaves every other page alone", () => {
    for (const p of [
      "/",
      "/archive",
      "/parsha/shemos",
      "/viewer",
      "/views/x",
      "",
      null,
      undefined,
    ]) {
      expect(isMalformedViewPath(p as string), String(p)).toBe(false);
    }
  });

  it("every publication address in the live sitemap (1 Jan 2027) is valid", () => {
    // Shape of the generated <loc> values: origin + /view/<uuid>.
    expect(isMalformedViewPath(new URL(`https://torahforthetable.com/view/${ID}`).pathname)).toBe(
      false,
    );
  });
});
