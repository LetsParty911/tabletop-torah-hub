import { describe, expect, it } from "vitest";
import { frameShowsErrorPage } from "./pdf-preview-frame";

const frame = (doc: unknown) => ({ contentDocument: doc as Document | null });

describe("preview frame outcome", () => {
  it("flags an error page served from this site", () => {
    expect(frameShowsErrorPage(frame({ contentType: "text/plain", URL: "https://x.test/view/a/pdf" }))).toBe(true);
    expect(frameShowsErrorPage(frame({ contentType: "text/html", URL: "https://x.test/view/a/pdf" }))).toBe(true);
  });
  it("accepts a redirect to the file host, a same-origin PDF and a not-yet-navigated frame", () => {
    expect(frameShowsErrorPage(frame(null))).toBe(false);
    expect(frameShowsErrorPage(frame({ contentType: "application/pdf", URL: "https://x.test/a.pdf" }))).toBe(false);
    expect(frameShowsErrorPage(frame({ contentType: "text/html", URL: "about:blank" }))).toBe(false);
    expect(frameShowsErrorPage(null)).toBe(false);
  });
  it("does not report a failure when the browser refuses access", () => {
    expect(frameShowsErrorPage({ get contentDocument(): Document { throw new Error("SecurityError"); } })).toBe(false);
  });
});
