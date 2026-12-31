import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/api.functions", () => ({ subscribeEmail: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn(), trackEventOnce: vi.fn() }));
vi.mock("@/lib/first-party-analytics", () => ({ trackFp: vi.fn(), captureSignupAttribution: vi.fn() }));

import { WeeklyEmailSignup } from "./WeeklyEmailSignup";

describe("homepage weekly email signup", () => {
  it("retains a single accessible signup with explicit consent and a stable anchor", () => {
    const html = renderToStaticMarkup(<WeeklyEmailSignup sourceId="homepage" />);
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("weekly-email-signup");
    const fieldId = ids.find(id => id.startsWith("weekly-email-signup-email-"));
    expect(fieldId).toBeTruthy();
    expect(html).toContain(`for="${fieldId}"`);
    expect(html).toContain("Weekly Torah signup — homepage");
    expect((html.match(/type="checkbox"/g) ?? []).length).toBe(1);
    expect(html).toContain("You can unsubscribe at any time.");
  });

  it("renders exactly one compact homepage signup below the PDF collection with a top shortcut", () => {
    const homepage = readFileSync("src/routes/index.tsx", "utf8");
    const countdown = readFileSync("src/components/UpdateCountdown.tsx", "utf8");
    expect((homepage.match(/<WeeklyEmailSignup\b/g) ?? []).length).toBe(1);
    expect(homepage).not.toContain('sourceId="homepage-top"');
    expect(homepage).toContain('sourceId="homepage"');
    const signup = homepage.match(/<WeeklyEmailSignup\b[\s\S]*?\/>/)?.[0];
    expect(signup).toBeDefined();
    expect(signup).toContain('variant="compact"');
    expect(signup).toContain('ctaLabel="Email reminders — available now"');
    expect(homepage).toContain("Never Miss a Week");
    expect(homepage).not.toMatch(/coming soon/i);
    expect(homepage).not.toMatch(/text messages? and (short )?phone call reminders/i);
    expect(homepage).not.toContain("These options are not available yet");
    expect(homepage).not.toContain("Divrei Torah in Hebrew — Coming Soon");
    const filters = homepage.indexOf('id="filters"');
    expect(filters).toBeGreaterThan(-1);
    expect(homepage.indexOf("<WeeklyEmailSignup")).toBeGreaterThan(homepage.indexOf('id="weekly-publication-list"'));
    expect(homepage.indexOf('href="#homepage-weekly-reminders"')).toBeLessThan(filters);
    expect(homepage).toContain('id="homepage-weekly-reminders"');
    // P28: phones show the dynamic free-publication count separately; desktop and the accessible button retain the longer Browse label.
    expect(homepage).toContain(`Browse <span className="max-sm:sr-only">this week's {resources.length}`);
    expect(homepage).toContain(`{resources.length} free printable {resources.length === 1 ? "publication" : "publications"}`);
    expect(homepage).toContain('selections"} available');
    expect(homepage).toContain("<DownloadAndPrintButtons");
    expect(countdown).not.toContain("#weekly-email-signup-top");
    expect((countdown.match(/href="#weekly-email-signup"/g) ?? []).length).toBe(2);
  });

  it("omits Coming Soon placeholders from Originals while retaining published edition and archive links", () => {
    const originals = readFileSync("src/routes/originals.tsx", "utf8");
    expect(originals).not.toMatch(/coming soon/i);
    expect(originals).toContain("Open Latest PDF");
    expect(originals).toContain("Browse Archive");
  });

  it("keeps a single email field, explicit consent, and the stable signup anchor", () => {
    const html = renderToStaticMarkup(<WeeklyEmailSignup sourceId="homepage" variant="compact" />);
    expect((html.match(/type="email"/g) ?? []).length).toBe(1);
    expect((html.match(/type="checkbox"/g) ?? []).length).toBe(1);
    expect(html).toContain('id="weekly-email-signup"');
  });

  it("uses distinct email fields across multiple mounted signup forms", () => {
    const html = renderToStaticMarkup(<><WeeklyEmailSignup sourceId="one" anchorId="signup-one" /><WeeklyEmailSignup sourceId="two" anchorId="signup-two" /></>);
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("preserves consent, existing subscription flow and analytics attribution", () => {
    const source = readFileSync("src/components/WeeklyEmailSignup.tsx", "utf8");
    expect(source.indexOf("if (!consent)")).toBeLessThan(source.indexOf("await subscribeEmail"));
    expect(source).toContain("email, consent: true, source: sourceId");
    expect(source).toContain("source_id: sourceId");
    expect(source).toContain("newsletter_signup:${sourceId}");
    expect(source).toContain('role="alert"');
    expect(source).toContain('role="status"');
  });
});
