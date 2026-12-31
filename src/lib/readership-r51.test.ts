import { describe,it,expect } from "vitest";
import { pdfCorrelationState } from "./pdf-action-correlation";
import { canonicalInstallMetadata } from "./pwa-install-controller";
import { canonicalCalendarMetadata } from "./calendar-tracking";
describe("R5.1 diagnostic and feature contracts", () => {
 it("labels cookie correlation without returning cookie data", () => {
  expect(pdfCorrelationState(null,"abc","tftt_vid=abc")).toBe("untagged");
  expect(pdfCorrelationState("action","a b","x=y; tftt_vid=a%20b")).toBe("cookie_match");
  expect(pdfCorrelationState("action","abc","tftt_vid=other")).toBe("cookie_unavailable");
  expect(pdfCorrelationState("action","abc","tftt_vid=%")).toBe("cookie_unavailable");
 });
 it("distinguishes installed from a click and calendar intent", () => {
  expect(canonicalInstallMetadata({action:"installed",variant:"white_navy_a"})?.action).toBe("browser_installed");
  expect(canonicalInstallMetadata({action:"button_click",variant:"white_navy_a",placement:"header"})?.action).toBe("click");
  expect(canonicalCalendarMetadata({action:"provider_click",placement:"homepage",provider:"google"})).not.toBeNull();
 });
});
