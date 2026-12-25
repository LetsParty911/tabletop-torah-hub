import { describe, expect, it } from "vitest";
import { isTestBrowser, isTestHost, isTestSiteRequest } from "./test-traffic";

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

describe("the Claude desktop browser is test traffic", () => {
  const desktop =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Claude/20.3155.1 Chrome/156.0.8078.159 Electron/45.8.2 Safari/537.36 MSIX";

  it("is dropped even on the published site", () => {
    expect(isTestBrowser(desktop)).toBe(true);
    expect(
      isTestSiteRequest(
        request("https://torahforthetable.com/api/events", {
          origin: "https://torahforthetable.com",
          "user-agent": desktop,
        }),
      ),
    ).toBe(true);
  });

  it("does not catch ordinary readers or Claude's crawlers", () => {
    for (const userAgent of [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36",
      "Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
      "Mozilla/5.0 (compatible; Claude-User/1.0)",
      "",
    ]) {
      expect(isTestBrowser(userAgent), userAgent).toBe(false);
    }
  });
});
