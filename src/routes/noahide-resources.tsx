import { createFileRoute, redirect } from "@tanstack/react-router";

// Retired public resource page; retain old bookmarks without displaying
// the removed material. Historical analytics and security remain intact.
export const Route = createFileRoute("/noahide-resources")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true, statusCode: 302 });
  },
});
