import { createFileRoute } from "@tanstack/react-router";
import { AW_REDIRECT_TARGET } from "@/lib/antwerp-redirects";

/** /aw — short link for the Antwerp Bulletin WhatsApp ad. Temporary redirect, like /s. */
export const Route = createFileRoute("/aw")({
  server: {
    handlers: {
      GET: async () =>
        new Response(null, {
          status: 302,
          headers: {
            Location: AW_REDIRECT_TARGET,
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex",
          },
        }),
    },
  },
});
