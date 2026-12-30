import { createFileRoute } from "@tanstack/react-router";

/** /amazing — Amazing campaign referral. */
export const Route = createFileRoute("/amazing")({
  server: {
    handlers: {
      GET: async () =>
        new Response(null, {
          status: 302,
          headers: {
            Location: "https://torahforthetable.com/?utm_source=amazing&utm_medium=referral&utm_campaign=amazing",
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex",
          },
        }),
    },
  },
});
