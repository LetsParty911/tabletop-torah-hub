// Deliberate actions only. Opening a provider is not saving an event.
export type CalendarMetadata =
  | { action: "options_open"; placement: "homepage" }
  | { action: "provider_click"; placement: "homepage" | "pdf_return"; provider: "google" | "ics" };

export function sanitizeCalendarMetadata(value: Record<string, unknown>): CalendarMetadata | null {
  if (value.action === "options_open" && value.placement === "homepage")
    return { action: "options_open", placement: "homepage" };
  if (value.action === "provider_click" &&
      (value.placement === "homepage" || value.placement === "pdf_return") &&
      (value.provider === "google" || value.provider === "ics") &&
      !(value.placement === "pdf_return" && value.provider === "google"))
    return { action: "provider_click", placement: value.placement, provider: value.provider };
  return null;
}

export function recordCalendarAction(send: (name: "calendar_reminder", input: { metadata: CalendarMetadata }) => void, metadata: CalendarMetadata): void {
  try { send("calendar_reminder", { metadata }); } catch { /* Never block navigation. */ }
}

/** Accept both isolated candidate vocabulary and the earlier R4 wire contract. */
export function canonicalCalendarMetadata(value: Record<string, unknown>): Record<string, unknown> | null {
  const candidate = sanitizeCalendarMetadata(value);
  if (candidate?.action === "options_open") return { action: "click", placement: "homepage", state: "opening" };
  if (candidate?.action === "provider_click") return { action: "request", placement: candidate.placement, provider: candidate.provider };
  if (value.action === "click" && value.placement === "homepage" && (value.state === "opening" || value.state === "closing"))
    return { action: "click", placement: "homepage", state: value.state };
  if (value.action === "request") {
    // R2 used method/engagement_reminder; R4 and Option A use provider/pdf_return.
    // Reject conflicting aliases instead of arbitrarily assigning a request.
    if (value.provider != null && value.method != null && value.provider !== value.method) return null;
    return canonicalCalendarMetadata({
      action: "provider_click",
      placement: value.placement === "engagement_reminder" ? "pdf_return" : value.placement,
      provider: value.provider ?? value.method,
    });
  }
  return null;
}
