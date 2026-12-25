import { createFileRoute } from "@tanstack/react-router";
import { FEATURED_SONG } from "@/lib/featured-song";
import { readCorrelation, resolveWaitUntil, runInBackground } from "@/lib/pdf-route-diagnostics.server";
import { recordSongDownloadServed } from "@/lib/song-download.server";

// Redirects to the song file and records that the redirect was issued. It does
// not show that the file finished downloading.
export const Route = createFileRoute("/api/song-download")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const correlation = readCorrelation(request);
        if (correlation) {
          try {
            await runInBackground(recordSongDownloadServed(request, correlation), await resolveWaitUntil(request));
          } catch { /* tracking never blocks the download */ }
        }
        return new Response(null, {
          status: 302,
          headers: { Location: FEATURED_SONG.audioUrl, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
        });
      },
    },
  },
});
