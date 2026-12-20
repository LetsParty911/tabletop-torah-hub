import { createElement, forwardRef, useSyncExternalStore } from "react";
import { home, getReader, brief, scenario } from "../fixtures";
function current() {
  return { location: { href: window.location.pathname + window.location.search + window.location.hash,
    pathname: window.location.pathname, hash: window.location.hash.replace(/^#/, ""), state: window.history.state ?? {} } };
}
let snapshot = current();
const listeners = new Set<() => void>();
function refresh() { snapshot = current(); for (const listener of listeners) listener(); }
window.addEventListener("popstate", refresh);
window.addEventListener("hashchange", refresh);
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };
export function useRouterState({ select }: any) { return select(useSyncExternalStore(subscribe, () => snapshot)); }
export function useFixtureLocation() { return useSyncExternalStore(subscribe, () => snapshot).location; }
const router = { invalidate: async () => {} };
export function useRouter() { return router; }
export function createFileRoute(path: string) {
  return (options: any) => ({ ...options, useLoaderData: () => {
    if (path === "/") return home;
    if (path === "/brief-insights") return brief;
    if (path === "/view/$id") return getReader(window.location.pathname.split("/")[2]);
    throw new Error("Unavailable fixture route");
  } });
}
export const notFound = () => new Error("Unknown fixture");
export const Link = forwardRef<HTMLAnchorElement, any>(function TestLink({ to, params, hash, search, state, children, onClick, ...props }, ref) {
  const path = String(to ?? "/").replace(/\$(\w+)/g, (_, key) => encodeURIComponent(params?.[key] ?? ""));
  const query = new URLSearchParams({ scenario, ...search }).toString();
  const href = path + "?" + query + (hash ? "#" + hash.replace(/^#/, "") : "");
  return createElement("a", { ...props, ref, href, onClick: (event: any) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || props.target === "_blank") return;
    event.preventDefault();
    const oldPath = window.location.pathname;
    history.pushState(state ?? {}, "", href);
    refresh();
    if (!hash && oldPath !== path) window.scrollTo(0, 0);
    if (hash && hash !== "this-weeks-collection") document.getElementById(hash)?.scrollIntoView();
  } }, children);
});