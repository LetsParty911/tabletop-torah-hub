import { createFileRoute, redirect } from "@tanstack/react-router";

// Retire the public resource page while preserving existing inbound links.
export const Route = createFileRoute("/noahide-resources")({
  beforeLoad: () => { throw redirect({ to: "/", replace: true, statusCode: 301 }); },
});
