import { createFileRoute } from "@tanstack/react-router";

// The song was taken down. Old download links land on the home page.
export const Route = createFileRoute("/api/song-download")({
  server: {
    handlers: {
      GET: async () =>
        new Response(null, {
          status: 302,
          headers: { Location: "/", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
        }),
    },
  },
});
