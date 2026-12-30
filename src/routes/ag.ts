import { createFileRoute } from "@tanstack/react-router";

/** /ag — Antwerp Groskopf campaign referral. */
export const Route = createFileRoute("/ag")({
  server: {
    handlers: {
      GET: async () =>
        new Response(null, {
          status: 302,
          headers: {
            Location: "https://torahforthetable.com/?utm_source=antwerp_groskopf&utm_medium=referral&utm_campaign=antwerp_launch_5787",
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex",
          },
        }),
    },
  },
});
