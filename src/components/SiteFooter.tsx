import { Link } from "@tanstack/react-router";

import { SiteLogoHorizontal } from "@/components/SiteLogo";
import { trackFp } from "@/lib/first-party-analytics";

export function SiteFooter() {
  const linkClass =
    "flex min-h-11 min-w-0 items-center justify-center rounded-sm px-1 py-1 hover:text-primary hover:underline transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:min-h-0 sm:px-0 sm:py-0";

  return (
    <footer id="site-footer" role="contentinfo" className="space-y-1.5 px-4 pb-6 pt-2.5 sm:pb-8 md:pb-10">
      <Link
        to="/"
        aria-label="Torah For The Table — home"
        className="mx-auto mb-3 flex w-fit flex-col items-center gap-2"
      >
        <SiteLogoHorizontal />
        <span aria-hidden="true" className="h-px w-40 bg-accent/45 sm:w-52" />
      </Link>
      <div className="mx-auto grid max-w-sm grid-cols-2 items-stretch gap-x-3 gap-y-1 text-center text-sm leading-snug text-muted-foreground sm:max-w-3xl sm:grid-cols-3 sm:gap-x-5 sm:gap-y-2">
        <Link to="/" className={linkClass}>
          Home
        </Link>
        <Link to="/archive" className={linkClass}>
          Search Past Editions
        </Link>
        <Link to="/divrei-torah-parsha" className={linkClass}>
          Divrei Torah by Parsha
        </Link>
        <Link to="/publications" className={linkClass}>
          Publications
        </Link>
        <Link to="/brief-insights" className={linkClass}>
          Brief Insights
        </Link>
        <Link to="/originals" className={linkClass}>
          Our Originals
        </Link>
        <Link to="/hidden-gems" className={linkClass}>
          Hidden Gems
        </Link>
        <Link to="/" hash="share-with-a-friend" className={linkClass}>
          Share with a Friend
        </Link>
        <Link to="/about" className={linkClass}>
          About
        </Link>
        <Link to="/contact" className={linkClass}>
          Contact
        </Link>
        <Link to="/contact" hash="visitor-feedback" className={linkClass}>
          We’d Love to Hear From You
        </Link>
        <Link
          to="/noahide-resources"
          className={linkClass}
          onClick={() => trackFp("noahide_footer_click", { metadata: { target_path: "/noahide-resources", placement: "site_footer" } })}
        >
          The Seven Noahide Laws (for non-Jewish visitors)
        </Link>
        <Link to="/privacy" className={linkClass}>
          Privacy
        </Link>
      </div>
      <p className="text-center text-sm text-muted-foreground">
        {`© ${new Date().getFullYear()} Torah For The Table`}
      </p>
      <p className="text-center text-xs text-muted-foreground">
        <Link
          to="/about"
          className="hover:text-primary hover:underline transition-colors duration-150"
        >
          Torah For The Table is a nonprofit Torah-distribution project.
        </Link>
      </p>
    </footer>
  );
}
