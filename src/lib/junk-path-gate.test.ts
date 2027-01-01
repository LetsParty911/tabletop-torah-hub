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
    for (const p of ["/blog/2026-09-03", "/parsha/weekly", "/news/2026-09-03-weekly"]) {
      expect(isSitemapGluedPath(p), p).toBe(false);
    }
    // P36c (Daniel, 1 Jan 2027: "Block weekly1.0"): a changefreq word + decimal priority
    // is now glue on its own, so /view/weekly0.6 moves from 404 to 410. Still blocked either way.
    expect(isSitemapGluedPath("/view/weekly0.6")).toBe(true);
    expect(junkPathDecision("/view/weekly0.6")).toEqual({ action: "block", status: 410 });
  });
});

describe("P36c sitemap glue with no date (changefreq + priority only)", () => {
  it("answers the no-date glue with 410, on its own and glued onto any path", () => {
    for (const p of [
      // seen live in the last 14 days (home "/" and section pages have no <lastmod>)
      "/weekly1.0",
      "/aboutweekly0.5",
      "/contactweekly0.5",
      "/originalsweekly0.7",
      "/brief-insightsweekly0.5",
      "/divrei-torah-parshaweekly0.9",
      // the other changefreq words, a trailing slash, a deeper path, upper case
      "/daily0.5",
      "/monthly0.8",
      "/yearly0.3",
      "/hourly1.0",
      "/always0.1",
      "/never0.0",
      "/weekly1.0/",
      "/parsha/noach/weekly0.8",
      "/parsha/noachweekly0.8",
      "/publication/pirchei-weeklyweekly0.6",
      "/WEEKLY1.0",
    ]) {
      expect(junkPathDecision(p), p).toEqual({ action: "block", status: 410 });
      expect(isSitemapGluedPath(p), p).toBe(true);
      expect(isJunkCrawlerPath(p), p).toBe(true);
    }
  });

  it("ignores the query string and still blocks", () => {
    expect(junkPathDecision("/weekly1.0?utm_source=x")).toEqual({ action: "block", status: 410 });
    expect(isSitemapGluedPath("/aboutweekly0.5#top")).toBe(true);
  });

  it("never touches real pages or look-alikes without the decimal priority", () => {
    for (const p of [
      "/",
      "/about",
      "/contact",
      "/originals",
      "/brief-insights",
      "/divrei-torah-parsha",
      "/hidden-gems",
      "/short-vorts",
      "/publication/pirchei-weekly",
      "/publication/the-weekly-dvar",
      "/parsha/noach/5786",
      "/yom-tov/pesach/5786",
      "/weekly",
      "/weekly1",
      "/weekly10",
      "/weekly-1.0",
      "/daily-dose",
      "/never-again",
      "/weekly1.0/next",
      `/view/${ID}`,
      `/view/${ID}/pdf`,
    ]) {
      expect(junkPathDecision(p), p).toEqual({ action: "allow" });
      expect(isSitemapGluedPath(p), p).toBe(false);
    }
  });
});
