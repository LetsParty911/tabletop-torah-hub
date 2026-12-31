// P23 wire contract for the passive CTA impression, shared by browser, server
// ingest and the admin report. Pure: no browser or React imports.

export type CtaFeature = "install_app" | "calendar_reminder";
export type CtaPlacement = "header" | "homepage" | "pdf_return";
export type CtaImpressionMetadata = {
  feature: CtaFeature;
  placement: CtaPlacement;
  tracking_version: 1;
};

export const CTA_IMPRESSION_EVENT = "cta_impression";
const PLACEMENTS: Record<CtaFeature, readonly CtaPlacement[]> = {
  install_app: ["header", "homepage"],
  calendar_reminder: ["homepage", "pdf_return"],
};

/** Server and report contract: only known feature/placement pairs, nothing else kept. */
export function sanitizeCtaImpression(
  value: Record<string, unknown>,
): CtaImpressionMetadata | null {
  const feature = value.feature;
  const placement = value.placement;
  if (feature !== "install_app" && feature !== "calendar_reminder") return null;
  if (typeof placement !== "string" || !PLACEMENTS[feature].includes(placement as CtaPlacement))
    return null;
  return { feature, placement: placement as CtaPlacement, tracking_version: 1 };
}
