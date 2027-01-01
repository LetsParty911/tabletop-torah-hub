import { describe, expect, it } from "vitest";
import { isJunkCrawlerPath, isSitemapGluedPath, junkPathDecision } from "./malformed-view-path";

const ID = "f650a03e-fd8c-4731-b74e-72adcefa0877";

describe("P36 step 2b junk-path gate", () => {
  it("lets every real address through untouched (readers and real crawlers alike)", () => {
    for (const p of [
      "/",
      `/view/${ID}`,
      `/view/${ID}/`,
      `/view/${ID}/pdf`,
      `/view/${ID}/download`,
      `/view/${ID.toUpperCase()}`,
      "/parsha/matos-masei/5786",
      "/parsha/bereishis",
      "/archive",
      "/publications",
      "/originals",
      "/sitemap.xml",
      "/robots.txt",
      "/api/events",
      "/admin",
      "/k",
      "/view",
    ]) {
      expect(junkPathDecision(p), p).toEqual({ action: "allow" });
      expect(isSitemapGluedPath(p), p).toBe(false);
    }
  });

  it("answers sitemap glue on any path with 410 Gone", () => {
    for (const p of [
      `/view/${ID}2026-09-03weekly0.6`,
      `/view/${ID}2026-09-03weekly0.6/`,
      "/parsha/matos-masei/57862026-07-09weekly0.8",
      "/parsha/bereishis2026-10-18monthly0.5",
      "/archive2026-12-01daily1.0",
      "/originals2026-12-01T10:00:00+00:00weekly0.7",
      "/2026-12-31daily1",
    ]) {
      expect(junkPathDecision(p), p).toEqual({ action: "block", status: 410 });
      expect(isJunkCrawlerPath(p), p).toBe(true);
    }
  });

  it("answers other broken /view/ ids with 404", () => {
    for (const p of [
      `/view/not-an-id`,
      `/view/${ID.slice(0, 30)}`,
      `/view/${ID}x`,
      `/view/${ID}/pdf/extra`,
      "/view/../admin",
    ]) {
      expect(junkPathDecision(p), p).toEqual({ action: "block", status: 404 });
    }
  });

  it("sends a real reader whose chat app added punctuation to the clean page", () => {
    for (const suffix of [".", ")", ",", "%29", "%2E", "%20", ").", '"', "%22"]) {
      expect(junkPathDecision(`/view/${ID}${suffix}`), suffix).toEqual({
        action: "redirect",
        location: `/view/${ID}`,
      });
    }
    expect(junkPathDecision(`/view/${ID.toUpperCase()}/pdf.`)).toEqual({
      action: "redirect",
      location: `/view/${ID}/pdf`,
    });
  });

  it("never matches a path that only has a date or only a word", () => {
    for (const p of [
      "/blog/2026-09-03",
      "/parsha/weekly",
      "/news/2026-09-03-weekly",
      "/view/weekly0.6",
    ]) {
      expect(isSitemapGluedPath(p), p).toBe(false);
    }
  });
});
