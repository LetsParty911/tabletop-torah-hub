import { afterEach, describe, expect, it, vi } from "vitest";
import { isAutomatedAgent } from "@/lib/request-telemetry.server";
import { isPdfRequest } from "@/integrations/supabase/phase2-returning-analytics-v2";
import { pdfLinkHandlers } from "@/lib/pdf-link-handlers";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36";

describe("automation filter: readers are kept", () => {
  it.each([
    ["iOS Safari", `${IPHONE} Safari/604.1`],
    ["Android WebView", ANDROID],
    ["WebView that names WhatsApp", `${ANDROID} WhatsApp/2.26.1`],
    ["Facebook in-app", `${IPHONE} [FBAN/FBIOS;FBAV/500.0]`],
    ["Instagram in-app", `${IPHONE} Instagram 444.0.0.31.65`],
    ["CUBOT phone", "Mozilla/5.0 (Linux; Android 13; CUBOT X70) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36"],
  ])("%s", (_label, ua) => expect(isAutomatedAgent(ua)).toBe(false));
});

describe("automation filter: crawlers stay excluded", () => {
  it.each([
    "WhatsApp/2.23.20.0 A", "WhatsApp/2.22.19.78 I", "WhatsApp/2.2236.3 N",
    "facebookexternalhit/1.1", "Mozilla/5.0 (compatible; Googlebot/2.1)", "TelegramBot (like TwitterBot)",
    "Mozilla/5.0 (Windows NT 10.0) SkypeUriPreview Preview/0.5", "Mozilla/5.0 HeadlessChrome/130.0",
    "Mozilla/5.0 (compatible; bingbot/2.0)", "curl/8.4.0", "",
  ])("%s", (ua) => expect(isAutomatedAgent(ua)).toBe(true));
});

describe("returning report counts deliberate requests only", () => {
  it("counts Open PDF taps and downloads, not automatic viewer loads", () => {
    expect(isPdfRequest("publication_click", { action: "open_pdf" })).toBe(true);
    expect(isPdfRequest("download", null)).toBe(true);
    expect(isPdfRequest("pdf_open", null)).toBe(false);
    expect(isPdfRequest("publication_click", {})).toBe(false);
  });
});

describe("PDF link handlers", () => {
  const anchor = () => ({ currentTarget: { href: "/view/x/pdf?a=old&v=me" }, button: 1 }) as never;
  afterEach(() => vi.clearAllMocks());
  it("records a middle click once and ignores a right button", () => {
    const record = vi.fn();
    const h = pdfLinkHandlers("/view/x/pdf", record);
    h.onAuxClick(anchor());
    h.onAuxClick({ button: 2 } as never);
    expect(record).toHaveBeenCalledTimes(1);
  });
  it.each(["onPointerDown", "onContextMenu"] as const)("%s restores the clean address", (name) => {
    const event = anchor() as unknown as { currentTarget: { href: string } };
    pdfLinkHandlers("/view/x/pdf", vi.fn())[name](event as never);
    expect(event.currentTarget.href).toBe("/view/x/pdf");
  });
});
