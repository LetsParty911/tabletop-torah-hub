import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  GA4_DIRECT_EVENTS,
  GA4_MEASUREMENT_ID,
  installPdfEngagementTracking,
  trackEvent,
  trackEventOnce,
} from "./analytics";

type Queue = unknown[];
const dl = () => (window as unknown as { dataLayer: Queue }).dataLayer;
const isArgs = (x: unknown) => Object.prototype.toString.call(x) === "[object Arguments]";
const gtagCommands = () =>
  dl()
    .filter(isArgs)
    .map((a) => Array.from(a as ArrayLike<unknown>));
const pushes = () => dl().filter((x) => !isArgs(x)) as Array<Record<string, unknown>>;

beforeEach(() => {
  (window as unknown as { dataLayer: Queue }).dataLayer = [];
  window.history.replaceState({}, "", "/");
  sessionStorage.clear();
});
afterEach(() => {
  document.body.innerHTML = "";
});

describe("P30 GA4 direct events", () => {
  it("queues exactly one gtag event with the correct GA4 ID for each listed event", () => {
    for (const name of GA4_DIRECT_EVENTS)
      trackEvent(name, { file_id: "abc", parsha: "Shemos", count: 3 });
    const commands = gtagCommands();
    expect(commands).toHaveLength(GA4_DIRECT_EVENTS.size);
    for (const [i, name] of [...GA4_DIRECT_EVENTS].entries()) {
      expect(commands[i][0]).toBe("event");
      expect(commands[i][1]).toBe(name);
      expect(commands[i][2]).toEqual({
        file_id: "abc",
        parsha: "Shemos",
        count: 3,
        send_to: GA4_MEASUREMENT_ID,
      });
    }
    expect(GA4_MEASUREMENT_ID).toBe("G-18CZTJF2FS");
  });

  it("marks dataLayer pushes ga4_direct so a future GTM tag can exclude them", () => {
    trackEvent("copy_link", { file_id: "x" });
    expect(pushes()[0]).toMatchObject({ event: "copy_link", file_id: "x", ga4_direct: true });
  });

  it("leaves other dataLayer events untouched (no gtag command, no flag)", () => {
    trackEvent("some_other_event", { a: 1 });
    expect(gtagCommands()).toHaveLength(0);
    expect(pushes()[0]).not.toHaveProperty("ga4_direct");
  });

  it("sends nothing on admin routes", () => {
    window.history.replaceState({}, "", "/admin");
    trackEvent("pdf_view", { file_id: "x" });
    expect(dl()).toHaveLength(0);
  });

  it("keeps GA4 parameters flat and short", () => {
    trackEvent("contact_submit", {
      subject: "s".repeat(300),
      nested: { a: 1 },
      empty: null,
      ok: true,
    });
    expect(gtagCommands()[0][2]).toEqual({
      subject: "s".repeat(100),
      ok: true,
      send_to: GA4_MEASUREMENT_ID,
    });
  });

  it("once-per-session popup events reach GA4 once", () => {
    trackEventOnce("whats_new_popup_shown", { version: 1 });
    trackEventOnce("whats_new_popup_shown", { version: 1 });
    expect(gtagCommands()).toHaveLength(1);
  });
});

describe("P30 pdf_engagement on PDF links", () => {
  it("fires once for a click on a /view/<id> link, not for other links", () => {
    const cleanup = installPdfEngagementTracking();
    document.body.innerHTML =
      '<a id="pdf" href="/view/0c8fff7a-cf2b-47df-b727-3499680fb748"><span id="inner">Vayechi tidbits</span></a>' +
      '<a id="direct" href="/view/0c8fff7a-cf2b-47df-b727-3499680fb748/pdf">PDF</a>' +
      '<a id="other" href="/archive">Archive</a><a id="ext" href="https://example.com/view/0c8fff7a-cf2b-47df-b727-3499680fb748">x</a>';
    const click = (id: string) =>
      document
        .getElementById(id)!
        .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    const stop = (e: Event) => e.preventDefault();
    document.addEventListener("click", stop);
    click("inner");
    click("direct");
    click("other");
    click("ext");
    document.removeEventListener("click", stop);
    cleanup();
    click("inner");
    const commands = gtagCommands();
    expect(commands).toHaveLength(2);
    expect(commands[1][2]).toMatchObject({ file_name: "/view/0c8fff7a-cf2b-47df-b727-3499680fb748/pdf" });
    expect(commands[0][1]).toBe("pdf_engagement");
    expect(commands[0][2]).toMatchObject({
      file_id: "0c8fff7a-cf2b-47df-b727-3499680fb748",
      file_name: "/view/0c8fff7a-cf2b-47df-b727-3499680fb748",
      link_text: "Vayechi tidbits",
      send_to: GA4_MEASUREMENT_ID,
    });
  });
});
