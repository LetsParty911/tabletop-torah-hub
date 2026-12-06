import { createFileRoute } from "@tanstack/react-router";

// Retired endpoint: old cached clients may still POST here. Discard the body
// without parsing it, inspecting telemetry, or writing a fingerprint record.
export function rejectRetiredFingerprint(): Response {
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

export const Route = createFileRoute("/api/enhanced-fingerprint")({
  server: {
    handlers: {
      POST: () => rejectRetiredFingerprint(),
    },
  },
});
