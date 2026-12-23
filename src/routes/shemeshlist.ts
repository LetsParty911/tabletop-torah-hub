import { createFileRoute } from "@tanstack/react-router";
import { outreachRouteOptions } from "@/lib/legacy-public-redirects.route";

export const Route = createFileRoute("/shemeshlist")(outreachRouteOptions("/shemeshlist"));
