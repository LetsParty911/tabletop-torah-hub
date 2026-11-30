const LOGO_STACKED = "/brand/f3-v2/logo-master.svg";
const LOGO_HEADER_DESKTOP = "/assets/logo-header-desktop.webp";
const LOGO_HEADER_TABLET = "/assets/logo-header-tablet.webp";
const LOGO_HEADER_MOBILE = "/assets/logo-header-mobile.webp";
const LOGO_FOOTER = "/assets/logo-footer.webp";
const LOGO_ICON = "/brand/f3-v2/favicon.svg";

const BRAND_COMPACT = "/assets/brand-logo-compact.webp";

/** Approved F3 D3 vector lockup. Keep the sticky header compact. */
export function SiteLogoHorizontal({ className = "", mobileHeader = false }: { className?: string; mobileHeader?: boolean }) {
  return (
    <img
      src="/brand/f3-v2/logo-horizontal.svg"
      alt="TorahForTheTable.com"
      width={610}
      height={208}
      className={`block h-auto max-w-full object-contain ${mobileHeader ? "w-[190px] sm:w-[220px]" : "w-[160px] sm:w-[185px]"} md:w-[205px] ${className}`}
    />
  );
}

/** Crisp footer wordmark rendered in HTML so there are no raster artifacts. */
export function SiteLogoFooter({ className = "" }: { className?: string }) {
  const gold = {
    backgroundImage: "linear-gradient(180deg, #fff2b2 0%, #f3c454 42%, #c98a1f 100%)",
    WebkitBackgroundClip: "text",
    backgroundClip: "text",
    color: "transparent",
  } as const;

  return (
    <span
      className={`block w-[min(76vw,400px)] overflow-hidden rounded-lg border border-white/5 bg-[#031b35] px-4 py-2.5 shadow-sm sm:w-[min(62vw,420px)] sm:px-5 sm:py-3 ${className}`}
      aria-label="TorahForTheTable.com"
    >
      <span className="block whitespace-nowrap text-center font-serif text-[1.28rem] font-semibold leading-none tracking-[-0.035em] sm:text-[1.55rem]">
        <span style={gold}>TorahFor</span>
        <span className="text-white">TheTable</span>
        <span className="text-[0.72em]" style={gold}>.com</span>
      </span>
      <span
        className="mx-auto mt-1.5 block h-px w-[82%]"
        style={{ backgroundImage: "linear-gradient(90deg, transparent, #e0a334 18%, #fff1ad 50%, #e0a334 82%, transparent)" }}
      />
    </span>
  );
}

/** Full homepage brand banner: mobile-safe crop under 640px, full artwork above. */
export function BrandBanner() {
  return (
    <picture>
      <source media="(max-width: 639px)" srcSet="/assets/brand-banner-mobile.webp" />
      <source
        srcSet="/assets/brand-banner-800.webp 800w, /assets/brand-banner-1280.webp 1280w, /assets/brand-banner-1920.webp 1920w"
        sizes="(min-width: 1024px) 1024px, 100vw"
      />
      <img
        src="/assets/brand-banner-1280.webp"
        alt="Torah For The Table — Torah. For your table."
        width={1280}
        height={427}
        fetchPriority="high"
        className="block h-auto w-full rounded-lg shadow-sm"
      />
    </picture>
  );
}

/** Full stacked lockup for page headers on light backgrounds. */
export function SiteLogoStacked({ className = "" }: { className?: string }) {
  return (
    <img
      src={LOGO_STACKED}
      alt="Torah For The Table"
      width={320}
      height={322}
      className={`h-36 w-auto max-w-full object-contain sm:h-40 ${className}`}
    />
  );
}

/** Icon-only mark. */
export function SiteLogoIcon({
  className = "",
  size = 48,
}: {
  className?: string;
  size?: number;
}) {
  return (
    <img
      src={LOGO_ICON}
      alt="Torah For The Table"
      width={size}
      height={size}
      className={`object-contain ${className}`}
    />
  );
}
