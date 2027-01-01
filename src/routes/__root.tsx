import { Outlet, Link, createRootRoute, HeadContent, Scripts, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Menu, Search, X, ChevronDown } from "lucide-react";
import { SongMiniBar, SongPlayerProvider, useSongControls } from "@/components/SongPlayer";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { HeaderSearchToggle } from "@/components/HeaderSearchToggle";
import { MobileSearchToggle } from "@/components/MobileSearchToggle";
import { InstallAppButton, InstallAppProvider } from "@/components/InstallAppButton";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { requestWeeklyCollection, requestPersonalView, MY_TABLE_ANCHOR, MY_FAVORITES_ANCHOR } from "@/lib/weekly-navigation";
import appCss from "../styles.css?url";
import { supabase } from "@/integrations/supabase/client";
import { registerPwa } from "@/pwa-register";
import { BUILD_ID, reloadsDataOnResume, startSiteFreshness } from "@/lib/site-freshness";
import { captureAttribution, trackPageView } from "@/lib/site-analytics";
import {
  startHeartbeat,
  startHumanSignalWatcher,
  startScrollDepthWatcher,
  startOutboundClickWatcher,
  trackFp,
  trackRouteView,
} from "@/lib/first-party-analytics";
import { startScriptErrorWatcher } from "@/lib/script-errors";
import { notFoundContext, notFoundPathKind } from "@/lib/not-found-context";

import { SiteLogoHorizontal } from "@/components/SiteLogo";
import { VisitorWelcome } from "@/components/VisitorWelcome";
import { NavigationStatus } from "@/components/NavigationStatus";
import { MaintenancePage } from "@/components/MaintenancePage";
import { isAdminPath } from "@/lib/maintenance";
import { getMaintenanceStatus } from "@/lib/maintenance.functions";
import { NavigationTimeoutError, claimHardReload, withNavigationTimeout } from "@/lib/navigation-recovery";
import { knownSiteStatus, readSiteStatus, rememberSiteStatus, settleSiteStatus } from "@/lib/site-status-client";
import { failureKind } from "@/lib/weekly-reliability";

const MAINTENANCE_CLIENT_TIMEOUT_MS = 8_000;
let siteStatusFailureReported = false;

function safeSessionStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}
import { getSafePostLoginRedirect, POST_LOGIN_REDIRECT_KEY } from "@/lib/auth-redirect";
import { installPdfEngagementTracking } from "@/lib/analytics";

// GTM loads GA4 (container GTM-WMVV6CJ7). Site events reach GA4 through the
// Google tag GTM loads (see GA4_DIRECT_EVENTS in lib/analytics).
const GTM_CONTAINER_ID = "GTM-WMVV6CJ7";
const GTM_IDLE_FALLBACK_MS = 8000;

declare global {
  interface Window {
    dataLayer: unknown[];
  }
}

function GoogleAnalytics() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isAdmin =
    pathname === "/admin" || pathname.startsWith("/admin/") || pathname.startsWith("/admin-analytics");
  const [internalStatus, setInternalStatus] = useState<"pending" | "internal" | "external">("pending");

  useEffect(() => {
    if (isAdmin) return;
    let active = true;
    // Check the server-signed marker before loading third-party page analytics.
    // In case of an unavailable check, avoid accidentally counting the owner.
    fetch("/api/internal-device", { credentials: "same-origin", cache: "no-store" })
      .then((r) => { if (!r.ok) throw new Error("Unable to verify internal browser"); return r.json(); })
      .then((value: { internal?: boolean }) => {
        if (active) setInternalStatus(value.internal === true ? "internal" : "external");
      })
      .catch(() => { if (active) setInternalStatus("pending"); });
    return () => { active = false; };
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) return;
    return installPdfEngagementTracking();
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin || internalStatus !== "external") return;
    if (typeof window === "undefined") return;
    if (!GTM_CONTAINER_ID) return;
    if (document.getElementById("gtm-src")) return;

    // P22: GTM (and the tags it loads) waits for the reader's first interaction,
    // or GTM_IDLE_FALLBACK_MS, so it stays off the first paint. First-party
    // analytics is unaffected.
    let started = false;
    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    const start = () => {
      if (started || document.getElementById("gtm-src")) return;
      started = true;
      cleanup();
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        "gtm.start": new Date().getTime(),
        event: "gtm.js",
      });
      const s = document.createElement("script");
      s.id = "gtm-src";
      s.async = true;
      s.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_CONTAINER_ID}`;
      document.head.appendChild(s);
    };
    const timer = window.setTimeout(start, GTM_IDLE_FALLBACK_MS);
    function cleanup() {
      window.clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, start);
    }
    for (const e of events) window.addEventListener(e, start, { once: true, passive: true });
    return cleanup;
  }, [isAdmin, internalStatus]);

  if (isAdmin || !GTM_CONTAINER_ID || internalStatus !== "external") return null;
  return (
    <noscript>
      <iframe
        src={`https://www.googletagmanager.com/ns.html?id=${GTM_CONTAINER_ID}`}
        height="0"
        width="0"
        style={{ display: "none", visibility: "hidden" }}
        title="gtm"
      />
    </noscript>
  );
}

function AuthRedirectHandler() {
  useEffect(() => {
    let cancelled = false;

    (async () => {
      if (typeof window === "undefined") return;

      const hasAuthCallback =
        window.location.search.includes("code=") ||
        window.location.hash.includes("access_token=") ||
        window.location.hash.includes("refresh_token=");

      if (hasAuthCallback) {
        try {
          await supabase.auth.exchangeCodeForSession(window.location.href);
        } catch {
          /* Lovable OAuth may already have restored the session. */
        }
      }

      const { data } = await supabase.auth.getSession();
      if (cancelled || !data.session) return;

      const saved = getSafePostLoginRedirect(
        window.sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY),
      );
      if (!saved) return;

      window.sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
      const current = window.location.pathname + window.location.search + window.location.hash;
      if (saved !== current) {
        window.location.replace(saved);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}

function NotFoundComponent() {
  // An address that is only an ID is usually a print copy made on the reader's
  // phone: it was never a web page, so say so instead of "the link changed".
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const bareId = notFoundPathKind(pathname) === "bare_id";
  useEffect(() => {
    if (typeof document === "undefined") return;
    trackFp("error", {
      metadata: {
        error_code: "not_found",
        status: 404,
        // document.referrer describes the page load; in-app navigation keeps
        // the address the reader arrived from.
        ...notFoundContext(window.location.pathname, document.referrer, window.location.origin),
      },
    });
    const previousTitle = document.title;
    document.title = "Page Not Found — Torah For The Table";
    let tag = document.querySelector('meta[name="robots"][data-notfound="1"]') as HTMLMetaElement | null;

    if (!tag) {
      tag = document.createElement("meta");
      tag.setAttribute("name", "robots");
      tag.setAttribute("data-notfound", "1");
      document.head.appendChild(tag);
    }
    tag.setAttribute("content", "noindex");
    return () => {
      document.title = previousTitle;
      tag?.parentNode?.removeChild(tag);
    };
  }, []);

  return (
    <div className="flex min-h-[65vh] items-center justify-center bg-background px-4 py-12">
      <div className="max-w-md text-center">
        <p className="text-sm font-medium uppercase tracking-widest text-muted-foreground">404</p>
        <h1 className="mt-3 text-3xl font-bold text-foreground sm:text-4xl">{bareId ? "This file can’t be reopened" : "Page not found"}</h1>
        <p className="mt-3 text-base text-muted-foreground">
          {bareId
            ? "If you were opening a Shabbos Table print copy, it was made on your device and has no web address. Prepare it again from This Week, then save the PDF before printing."
            : "This link may have changed or the page may no longer be available. You can still find Divrei Torah using the archive or search below."}
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            This Week
          </Link>
          <Link to="/archive" className="inline-flex items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-accent/10">Browse Archive</Link>
          <Link
            to="/contact"
            className="inline-flex items-center justify-center rounded-md border border-border bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            Contact
          </Link>
        </div>
        <form action="/archive" method="get" role="search" className="mt-6 flex gap-2">
          <label htmlFor="not-found-search" className="sr-only">Search Divrei Torah</label>
          <input id="not-found-search" name="q" type="search" placeholder="Search Divrei Torah" className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 text-base" />
          <Button type="submit">Search</Button>
        </form>
      </div>
    </div>
  );
}

export const Route = createRootRoute({
  // Persistent maintenance state, read server-side (fails closed on error).
  loader: async ({ location }) => {
    // Server render: wait for the authoritative answer (fails closed on error).
    if (typeof window === "undefined") {
      try {
        return await getMaintenanceStatus();
      } catch {
        return { enabled: true };
      }
    }
    // Client side: this check re-runs on every router reload, including the one
    // after a phone wakes. A failed re-check keeps the answer
    // this tab already has. Only a tab with no answer at all falls back to a
    // full page load (on a stall) or fails closed.
    try {
      const status = readSiteStatus(
        await withNavigationTimeout(getMaintenanceStatus(), MAINTENANCE_CLIENT_TIMEOUT_MS, "Site status check"),
      );
      return settleSiteStatus(status);
    } catch (error) {
      const known = knownSiteStatus();
      if (known !== null) {
        if (!siteStatusFailureReported) {
          siteStatusFailureReported = true;
          trackFp("error", { metadata: {
            kind: "site_status_check_failed",
            failure: error instanceof NavigationTimeoutError ? "timeout" : failureKind(error),
            online: navigator.onLine,
            visibility: document.visibilityState,
            build: BUILD_ID,
          } });
        }
        return { enabled: known };
      }
      if (error instanceof NavigationTimeoutError && claimHardReload(location.href, safeSessionStorage())) {
        window.location.assign(location.href);
        return new Promise<{ enabled: boolean }>(() => {});
      }
      return { enabled: true };
    }
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { property: "og:type", content: "website" },
      // P22: brand share card for pages without their own image (child routes override).
      { property: "og:image", content: "https://torahforthetable.com/brand/f3-v2/social-share.jpg" },
      { property: "og:image:alt", content: "Torah For The Table" },
      { name: "twitter:image", content: "https://torahforthetable.com/brand/f3-v2/social-share.jpg" },
      { name: "theme-color", content: "#09213C" },
      { name: "application-name", content: "Torah For The Table" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "Torah For The Table" },
      { name: "mobile-web-app-capable", content: "yes" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      // Warm only the PDF/thumbnail storage connection; never prefetch PDF bytes.
      { rel: "preconnect", href: "https://kwdeyzumetmjcvtbqnzl.supabase.co", crossOrigin: "anonymous" },
      { rel: "dns-prefetch", href: "https://kwdeyzumetmjcvtbqnzl.supabase.co" },
      // P26: the header logo is the first thing painted on every page; fetch it early.
      { rel: "preload", as: "image", type: "image/svg+xml", href: "/brand/f3-v2/logo-horizontal.svg?v=cloth-b", fetchPriority: "high" },
      { rel: "icon", type: "image/x-icon", href: "/brand/f3-v2/favicon.ico" },
      { rel: "icon", type: "image/svg+xml", sizes: "any", href: "/brand/f3-v2/favicon.svg" },
      { rel: "icon", type: "image/png", sizes: "16x16", href: "/brand/f3-v2/favicon-16.png" },
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/brand/f3-v2/favicon-32.png" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/brand/f3-v2/favicon-180.png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      {
        rel: "alternate",
        type: "text/plain",
        href: "https://torahforthetable.com/llms.txt",
        title: "llms.txt",
      },
      {
        rel: "sitemap",
        type: "application/xml",
        href: "https://torahforthetable.com/sitemap.xml",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  const shellPath = useRouterState({ select: (s) => s.location.pathname });
  const maintenance = useRouterState({
    select: (s) => (s.matches[0]?.loaderData as { enabled?: boolean } | undefined)?.enabled,
  });
  // Remember what the server rendered, so a later failed re-check cannot override it.
  useEffect(() => rememberSiteStatus(maintenance), [maintenance]);
  // Unknown state => fail closed for public paths.
  const showMaintenance = maintenance !== false && !isAdminPath(shellPath);
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {showMaintenance ? <MaintenancePage /> : children}
        <Scripts />
      </body>
    </html>
  );
}

function PwaRegistrar() {
  const router = useRouter();
  useEffect(() => {
    registerPwa();
    return startSiteFreshness(() => {
      if (router.state.status !== "idle") return;
      if (reloadsDataOnResume(router.state.location.pathname)) return router.invalidate();
      // Elsewhere leave the page's data alone, but still notice maintenance being
      // switched on. A failed or guessed answer changes nothing.
      return withNavigationTimeout(getMaintenanceStatus(), MAINTENANCE_CLIENT_TIMEOUT_MS, "Site status check")
        .then(value => {
          const status = readSiteStatus(value);
          const shown = knownSiteStatus();
          if (status.verified && shown !== null && status.enabled !== shown) window.location.reload();
        });
    });
  }, [router]);
  return null;
}

function PageViewTracker() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // Query-only navigation can carry a new campaign while pathname stays "/".
  // React to the query as well so the canonical stream records that arrival.
  // A hash-only change (an in-page anchor such as #homepage-weekly-reminders)
  // is not a new page and must not record a second page_view.
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  useEffect(() => {
    captureAttribution(pathname);
    trackPageView(pathname);
    trackRouteView(pathname);
  }, [pathname, searchStr]);

  useEffect(() => startHeartbeat(), []);
  useEffect(() => startHumanSignalWatcher(), []);
  useEffect(() => startScrollDepthWatcher(), []);
  useEffect(() => startOutboundClickWatcher(), []);
  useEffect(() => startScriptErrorWatcher(), []);

  return null;
}

function SiteNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const locationHref = useRouterState({ select: (s) => s.location.href });
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const mobileSearchTrigger = useRef<HTMLButtonElement>(null);
  const mobilePanel = useRef<HTMLDivElement>(null);
  const isAdmin =
    pathname === "/admin" || pathname.startsWith("/admin/") || pathname === "/admin-analytics";
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const song = useSongControls();
  const navigate = useNavigate();

  useEffect(() => {
    setMobileOpen(false);
    setSearchOpen(false);
  }, [locationHref]);
  useEffect(() => {
    if (mobileOpen) mobilePanel.current?.querySelector<HTMLElement>("input, a")?.focus();
  }, [mobileOpen]);

  if (isAdmin) return null;

  // A normal form submit loads a fresh page, which would cut off a playing song.
  const searchWithoutReload = (event: React.FormEvent<HTMLFormElement>) => {
    if (!song.isPlaying()) return;
    event.preventDefault();
    const q = String(new FormData(event.currentTarget).get("q") ?? "");
    setMobileOpen(false);
    setSearchOpen(false);
    void navigate({ to: "/archive", search: { q } });
  };

  const linkCls =
    "font-serif whitespace-nowrap text-base text-primary/80 hover:text-primary hover:underline transition-colors duration-150";
  const activeCls = "text-primary font-semibold underline decoration-accent underline-offset-4";
  const exploreActive = /^\/(archive|divrei-torah-parsha|parsha|yom-tov|publications?|hidden-gems)(\/|$)/.test(pathname);
  const mobileLinkCls =
    "block rounded-lg px-3 py-2.5 font-serif text-base text-primary/90 transition-colors hover:bg-accent/10 hover:text-primary";

  const SearchForm = ({ mobile = false }: { mobile?: boolean }) => (
    <form
      action="/archive"
      method="get"
      role="search"
      onSubmit={searchWithoutReload}
      className={mobile ? "flex gap-2 px-3 pb-2" : "mx-auto flex max-w-xl gap-2 px-1 pb-3"}
    >
      <label htmlFor={mobile ? "site-search-mobile" : "site-search-desktop"} className="sr-only">
        Search Divrei Torah
      </label>
      <div className="relative min-w-0 flex-1">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          id={mobile ? "site-search-mobile" : "site-search-desktop"}
          name="q"
          type="search"
          placeholder="Search Divrei Torah"
          className="h-11 w-full rounded-full border border-accent/35 bg-background pl-9 pr-4 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-accent focus:ring-2 focus:ring-ring sm:h-10"
          autoFocus={!mobile}
        />
      </div>
      <Button
        type="submit"
        className="inline-flex h-11 shrink-0 items-center justify-center rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-accent hover:text-accent-foreground sm:h-10"
      >
        Search
      </Button>
    </form>
  );

  return (
    <header
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          const wasSearchOpen = searchOpen;
          setMobileOpen(false);
          setSearchOpen(false);
          if (wasSearchOpen) (searchTrigger.current?.offsetParent ? searchTrigger : mobileSearchTrigger).current?.focus();
          else menuTrigger.current?.focus();
        }
      }}
      className="sticky top-0 z-40 border-b border-accent/20 bg-background sm:bg-background/95 sm:backdrop-blur-sm"
    >
      <nav aria-label="Primary" className="relative mx-auto max-w-5xl px-4 sm:px-6">
        <div className="flex items-center justify-between gap-1 py-1.5 sm:gap-3 md:py-2.5">
          <Link to="/" aria-label="Torah For The Table — home" className="min-w-0 shrink-0 max-sm:shrink">
            <SiteLogoHorizontal className="max-sm:!w-[clamp(125px,43vw,190px)] max-sm:!max-w-full" />
          </Link>

          <InstallAppButton compact />

          <div className="hidden items-center gap-5 lg:flex">
            <Link
              to="/"
              hash="this-weeks-collection"
              onClick={() => { setMobileOpen(false); if (pathname === "/") requestWeeklyCollection(); }}
              activeOptions={{ exact: true }}
              className={linkCls}
              activeProps={{ className: `${linkCls} ${activeCls}` }}
            >
              This Week
            </Link>
            <DropdownMenu>
              <DropdownMenuTrigger className={`${linkCls} ${exploreActive ? activeCls : ""} inline-flex items-center gap-1`}>Explore <ChevronDown className="h-4 w-4" aria-hidden="true" /></DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuItem asChild><Link to="/" hash={MY_TABLE_ANCHOR} onClick={() => { if (pathname === "/") requestPersonalView(MY_TABLE_ANCHOR); }}>My Shabbos Table</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to="/" hash={MY_FAVORITES_ANCHOR} onClick={() => { if (pathname === "/") requestPersonalView(MY_FAVORITES_ANCHOR); }}>My Favorites</Link></DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild><Link to="/divrei-torah-parsha">Browse by Parsha</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to="/divrei-torah-parsha" hash="yom-tov">Browse by Yom Tov</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to="/publications">Browse by Publication</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to="/hidden-gems">Hidden Gems</Link></DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild><Link to="/archive">Search Past Editions</Link></DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Link
              to="/brief-insights"
              className={linkCls}
              activeProps={{ className: `${linkCls} ${activeCls}` }}
            >
              Brief Insights
            </Link>
            <Link
              to="/originals"
              className={linkCls}
              activeProps={{ className: `${linkCls} ${activeCls}` }}
            >
              Our Originals
            </Link>
            <HeaderSearchToggle ref={searchTrigger} open={searchOpen} onToggle={() => setSearchOpen((open) => !open)} />
          </div>

          {/* P40: search one tap away on phones, not inside the menu. */}
          <MobileSearchToggle
            ref={mobileSearchTrigger}
            open={searchOpen}
            onToggle={() => { setMobileOpen(false); setSearchOpen((open) => !open); }}
          />

          <Button
            ref={menuTrigger}
            variant="ghost"
            type="button"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            aria-controls="mobile-navigation"
            onClick={() => { setSearchOpen(false); setMobileOpen((open) => !open); if (mobileOpen) menuTrigger.current?.focus(); }}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-1 px-1 text-primary hover:bg-transparent hover:text-primary lg:hidden"
          >
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-accent/35 bg-background transition-colors hover:bg-accent/10">
              {mobileOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
            <span className="text-xs font-semibold max-[359px]:sr-only">
              {mobileOpen ? "Close" : "Menu"}
            </span>
          </Button>
        </div>

        {searchOpen && <div id="site-search-panel" className="border-t border-accent/15 pt-3"><SearchForm /></div>}

        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent
            side="right"
            ref={mobilePanel}
            id="mobile-navigation"
            aria-label="Navigation menu"
            onClick={(event) => { if ((event.target as HTMLElement).closest("a")) setMobileOpen(false); }}
            className="z-[70] flex h-[100dvh] w-[min(22rem,90vw)] flex-col overflow-y-auto border-l border-accent/30 bg-background px-3 pb-6 pt-12 shadow-xl lg:hidden"
          >
            <SheetTitle className="px-3 font-serif text-lg text-primary">Explore Torah For The Table</SheetTitle>
            <SheetDescription className="px-3 text-sm">Browse weekly Divrei Torah and past editions.</SheetDescription>
            <SearchForm mobile />
            <div className="grid gap-1">
              <Link to="/" hash="this-weeks-collection" onClick={() => { setMobileOpen(false); if (pathname === "/") requestWeeklyCollection(); }} className={mobileLinkCls}>This Week</Link>
              <Link to="/" hash={MY_TABLE_ANCHOR} onClick={() => { setMobileOpen(false); if (pathname === "/") requestPersonalView(MY_TABLE_ANCHOR); }} className={mobileLinkCls}>My Shabbos Table</Link>
              <Link to="/" hash={MY_FAVORITES_ANCHOR} onClick={() => { setMobileOpen(false); if (pathname === "/") requestPersonalView(MY_FAVORITES_ANCHOR); }} className={mobileLinkCls}>My Favorites</Link>
              <Link to="/archive" className={mobileLinkCls}>Search Past Editions</Link>
              <Link to="/divrei-torah-parsha" className={mobileLinkCls}>Browse by Parsha</Link>
              <Link to="/divrei-torah-parsha" hash="yom-tov" className={mobileLinkCls}>Browse by Yom Tov</Link>
              <Link to="/publications" className={mobileLinkCls}>Browse by Publication</Link>
              <Link to="/brief-insights" className={mobileLinkCls}>Brief Insights</Link>
              <Link to="/originals" className={mobileLinkCls}>Our Originals</Link>
              <Link to="/hidden-gems" className={mobileLinkCls}>Hidden Gems</Link>
              <Link to="/" hash="share-with-a-friend" className={mobileLinkCls}>Share with a Friend</Link>
              <Link to="/about" className={mobileLinkCls}>About</Link>
              <Link to="/contact" className={mobileLinkCls}>Contact</Link>
            </div>
          </SheetContent>
        </Sheet>
      </nav>
      <SongMiniBar />
    </header>
  );
}

function RootComponent() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const publicPage = !isAdminPath(pathname);
  return (
    <SongPlayerProvider>
      <InstallAppProvider enabled={publicPage}>
        <AuthRedirectHandler />
        <GoogleAnalytics />
        <PageViewTracker />
        <PwaRegistrar />
        {publicPage && <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-background focus:p-3 focus:text-primary focus:outline-2 focus:outline-ring">Skip to content</a>}
        {publicPage && <NavigationStatus />}
        <SiteNav />
        {publicPage ? <main id="main-content" tabIndex={-1}><Outlet /></main> : <Outlet />}
        {publicPage && <VisitorWelcome />}
      </InstallAppProvider>
    </SongPlayerProvider>
  );
}
