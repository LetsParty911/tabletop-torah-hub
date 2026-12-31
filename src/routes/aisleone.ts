import { createFileRoute } from "@tanstack/react-router";

/** /aisleone — QR and printed-notice referral from copies distributed at Aisle One. */
export const Route = createFileRoute("/aisleone")({
  server: {
    handlers: {
      GET: async () =>
        new Response(null, {
          status: 302,
          headers: {
            Location: "https://torahforthetable.com/?utm_source=aisleone&utm_medium=qr&utm_campaign=aisle_one_print",
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex",
          },
        }),
    },
  },
});
