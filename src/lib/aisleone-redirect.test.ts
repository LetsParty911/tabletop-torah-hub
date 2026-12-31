import { describe, expect, it } from "vitest";
import { getLegacyPublicRedirect } from "./legacy-public-redirects";
import { isTrackableNavigation } from "./maintenance-traffic";
import { Route } from "@/routes/aisleone";

const TARGET = "https://torahforthetable.com/?utm_source=aisleone&utm_medium=qr&utm_campaign=aisle_one_print";

describe("/aisleone referral link", () => {
  it("redirects with fixed attribution and is never cached", async () => {
    const response: Response = await (Route.options as any).server.handlers.GET();
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(TARGET);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it.each(["/aisleone/*", "/AisleOne.", "/aisleone_"])("repairs the damaged copy %s", (path) => {
    expect(getLegacyPublicRedirect("https://torahforthetable.com" + path)).toEqual({
      status: 302,
      location: "https://torahforthetable.com/aisleone",
    });
  });
  it("leaves the clean address to the route", () => {
    expect(getLegacyPublicRedirect("https://torahforthetable.com/aisleone")).toBeUndefined();
  });
  it("is not counted as a page visit of its own", () => {
    expect(isTrackableNavigation(new Request("https://torahforthetable.com/aisleone"))).toBe(false);
  });
});
