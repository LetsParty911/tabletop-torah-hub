import { createFileRoute, redirect } from "@tanstack/react-router";

// The song was taken down. Links already shared land on the home page.
export const Route = createFileRoute("/parsha-in-song")({
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
});
