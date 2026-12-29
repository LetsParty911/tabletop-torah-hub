import { createFileRoute } from "@tanstack/react-router";
import { AE_REDIRECT_TARGET } from "@/lib/antwerp-redirects";

/** /ae — short link for the Antwerp Bulletin email ad. Temporary redirect, like /s. */
export const Route = createFileRoute("/ae")({
  server: {
    handlers: {
      GET: async () =>
        new Response(null, {
          status: 302,
          headers: {
            Location: AE_REDIRECT_TARGET,
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex",
          },
        }),
    },
  },
});
