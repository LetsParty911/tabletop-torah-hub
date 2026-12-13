import { redirect } from "@tanstack/react-router";
import { getLegacyPublicRedirect } from "./legacy-public-redirects";

type OutreachPath = "/beit" | "/rbsa" | "/rbsg" | "/sunshine" | "/shemeshlist";

/** Route-level fallback for the same fixed campaign targets as request middleware. */
export function outreachRouteOptions(path: OutreachPath) {
  const target = getLegacyPublicRedirect("https://torahforthetable.com" + path);
  if (!target) throw new Error("Missing outreach redirect configuration: " + path);

  const respond = () =>
    new Response(null, {
      status: target.status,
      headers: {
        Location: target.location,
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex",
      },
    });

  return {
    beforeLoad: () => {
      throw redirect({ href: target.location, reloadDocument: true });
    },
    server: { handlers: { GET: respond, HEAD: respond } },
  };
}
