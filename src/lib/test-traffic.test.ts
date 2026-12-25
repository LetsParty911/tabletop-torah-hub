import { describe, expect, it } from "vitest";
import { isTestHost, isTestSiteRequest } from "./test-traffic";

const request = (url: string, headers: Record<string, string> = {}) =>
  new Request(url, { headers });

describe("test copies of the site stay out of production analytics", () => {
  it("recognises preview, sandbox and local hosts only", () => {
    for (const host of [
      "localhost",
      "127.0.0.1",
      "tabletop-torah-hub-git-x-team.vercel.app",
      "preview--abc.lovable.app",
      "abc.lovableproject.com",
    ]) {
      expect(isTestHost(host), host).toBe(true);
    }
    // Deny list on purpose: the live site and anything unknown keep recording.
    for (const host of [
      "torahforthetable.com",
      "www.torahforthetable.org",
      "tabletop-torah-hub.lovable.app",
      "new-host.example",
      "vercel.app.example.com",
      "",
    ]) {
      expect(isTestHost(host), host).toBe(false);
    }
  });

  it("never drops a page on the published site, whatever address the server sees", () => {
    expect(
      isTestSiteRequest(
        request("http://localhost/api/events", { origin: "https://torahforthetable.com" }),
      ),
    ).toBe(false);
  });

  it("uses the sending page's origin, then referrer, then the request address", () => {
    expect(
      isTestSiteRequest(
        request("https://torahforthetable.com/api/events", {
          origin: "https://torahforthetable.com",
        }),
      ),
    ).toBe(false);
    expect(
      isTestSiteRequest(
        request("https://torahforthetable.com/view/x/pdf", { referer: "https://mail.google.com/" }),
      ),
    ).toBe(false);
    expect(
      isTestSiteRequest(
        request("https://torahforthetable.com/api/events", { origin: "http://localhost:3000" }),
      ),
    ).toBe(true);
    expect(
      isTestSiteRequest(
        request("https://a.vercel.app/view/x/pdf", { referer: "https://mail.google.com/" }),
      ),
    ).toBe(true);
    expect(isTestSiteRequest(request("http://localhost:3000/api/events"))).toBe(true);
    expect(
      isTestSiteRequest(request("https://torahforthetable.com/api/events", { origin: "null" })),
    ).toBe(false);
  });
});
