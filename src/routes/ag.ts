import { createFileRoute } from "@tanstack/react-router";
import { AG_REDIRECT_TARGET } from "@/lib/antwerp-redirects";

/** /ag — Antwerp Groskopf campaign referral. */
export const Route = createFileRoute("/ag")({
  server: {
    handlers: {
      GET: async () =>
        new Response(null, {
          status: 302,
          headers: {
            Location: AG_REDIRECT_TARGET,
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex",
          },
        }),
    },
  },
});
