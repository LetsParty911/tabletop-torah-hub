import { describe, expect, it } from "vitest";
import { applyDocumentSecurityHeaders, isPublicSiteHost } from "./security-headers";

describe("document security headers (P22)", () => {
  it("adds report-only CSP and Permissions-Policy everywhere", () => {
    const h = applyDocumentSecurityHeaders(new Headers(), "id-preview--abc.lovable.app");
    expect(h.get("Content-Security-Policy-Report-Only")).toContain("default-src 'self'");
    expect(h.get("Permissions-Policy")).toContain("camera=()");
    // Preview/editor hosts can still frame the site.
    expect(h.get("Content-Security-Policy")).toBeNull();
    expect(h.get("X-Frame-Options")).toBeNull();
  });
  it("enforces frame protection only on the public domain", () => {
    const h = applyDocumentSecurityHeaders(new Headers(), "torahforthetable.com");
    expect(h.get("Content-Security-Policy")).toBe("frame-ancestors 'self'");
    expect(h.get("X-Frame-Options")).toBe("SAMEORIGIN");
    expect(isPublicSiteHost("www.torahforthetable.com")).toBe(true);
    expect(isPublicSiteHost("torahforthetable.com.example.net")).toBe(false);
  });
});
