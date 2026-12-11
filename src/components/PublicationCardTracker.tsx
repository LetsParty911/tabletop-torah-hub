import type { ReactNode } from "react";
import { usePublicationImpression } from "@/hooks/use-publication-impression";
import { trackFp, type FpEventInput, type PublicationContext } from "@/lib/first-party-analytics";

type Props = PublicationContext & {
  className?: string;
  placementSection?: "weekly_originals" | "weekly_seasonal" | "weekly_additional" | "weekly_all" | "archive_group" | "pdf_content_search";
  placementPosition?: number;
  children: ReactNode;
};

/**
 * Wraps a publication card so it reports a deduped publication_impression
 * (>=50% visible for ~1s) and a publication_click only when the visitor opens
 * that publication. Download/share interactions inside the card do not count
 * as publication clicks. Presentation is unchanged — it renders the same
 * <article> element the card used before.
 */
export function PublicationCardTracker({ className, children, placementSection, placementPosition, ...pub }: Props) {
  // Preserve the existing event names and per-publication impression deduplication.
  const context: FpEventInput = {
    ...pub,
    ...(placementSection && Number.isSafeInteger(placementPosition) && (placementPosition ?? 0) > 0
      ? { metadata: { placement_section: placementSection, placement_position: placementPosition } }
      : {}),
  };
  const ref = usePublicationImpression<HTMLElement>(context);

  return (
    <article
      ref={ref}
      className={className}
      onClickCapture={(event) => {
        if (!pub.publication_id) return;
        const target = event.target;
        if (!(target instanceof Element)) return;

        const link = target.closest("a");
        const href = link?.getAttribute("href");
        if (!href) return;

        let pathname = href;
        try {
          pathname = new URL(href, window.location.origin).pathname;
        } catch {
          return;
        }

        const normalizedPath = pathname.replace(/\/+$/, "");
        const publicationPath = `/view/${pub.publication_id}`;
        if (normalizedPath !== publicationPath) return;

        trackFp("publication_click", context);
      }}
    >
      {children}
    </article>
  );
}

export default PublicationCardTracker;
