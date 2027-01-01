// P42 / P3: what the Thursday-reminder button sends for open, Google and
// calendar-file taps (checked by AddToCalendar.p42-replay.test.tsx) and what
// /api/events must store for it (checked by -events.p42-calendar.test.ts).
export const P42_CALENDAR_WIRE = [
  { metadata: { action: "options_open", placement: "homepage" }, stored: { action: "click", placement: "homepage", state: "opening" } },
  { metadata: { action: "provider_click", placement: "homepage", provider: "google" }, stored: { action: "request", placement: "homepage", provider: "google" } },
  { metadata: { action: "provider_click", placement: "homepage", provider: "ics" }, stored: { action: "request", placement: "homepage", provider: "ics" } },
  { metadata: { action: "provider_click", placement: "pdf_return", provider: "ics" }, stored: { action: "request", placement: "pdf_return", provider: "ics" } },
] as const;
