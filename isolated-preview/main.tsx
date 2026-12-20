import React from "react";
import { createRoot } from "react-dom/client";
import "../src/styles.css";
import { Route as Home } from "../src/routes/index";
import { Route as Reader } from "../src/routes/view.$id";
import { Route as Brief } from "../src/routes/brief-insights";
import { SiteLogoHorizontal } from "../src/components/SiteLogo";
import { useFixtureLocation, Link } from "./shims/router";
import { getReader, scenario } from "./fixtures";
import "./test.css";
// Prevent all test links from navigating to external services. Analytics,
// signup, server loaders, and share destinations are independently stubbed.
document.addEventListener("click", event => {
  const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!anchor) return;
  const destination = new URL(anchor.getAttribute("href")!, window.location.href);
  if (destination.origin !== window.location.origin && destination.protocol !== "blob:") {
    event.preventDefault(); event.stopImmediatePropagation();
    document.getElementById("blocked-external")!.textContent = "External navigation is disabled in the test fixture.";
  }
}, true);
function App() {
  const { pathname } = useFixtureLocation();
  const Component = pathname === "/" ? Home.component : pathname === "/brief-insights" ? Brief.component :
    /^\/view\/[^/]+$/.test(pathname) && getReader(pathname.split("/")[2]) ? Reader.component : null;
  return <><aside className="fixture-notice" aria-label="Isolated test environment">
    <strong>TEST ENVIRONMENT — synthetic data only</strong><span>No real PDFs, emails, analytics or production access.</span>
    <nav><a href="/?scenario=pending" aria-current={scenario === "pending" ? "page" : undefined}>Before Thursday</a>
      <a href="/?scenario=live" aria-current={scenario === "live" ? "page" : undefined}>Collection live</a>
      <Link to="/brief-insights">Brief Insights test</Link></nav><span id="blocked-external" role="status" /></aside>
    <header className="fixture-header"><Link to="/"><SiteLogoHorizontal /></Link><Link to="/" hash="this-weeks-collection">Browse selections</Link></header>
    <main>{Component ? <Component key={pathname} /> : <section className="mx-auto max-w-xl p-8"><h1 className="text-2xl font-bold">Outside test scope</h1><p>This isolated environment implements the homepage, sample publication reader and Brief Insights. No production endpoint is available.</p><Link to="/">Return to test homepage</Link></section>}</main></>;
}
createRoot(document.getElementById("root")!).render(<App />);