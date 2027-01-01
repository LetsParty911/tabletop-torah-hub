import { useEffect, useRef, useState } from "react";
import { mediumThumbnailUrl, smallThumbnailUrl, thumbnailSrcSet } from "@/lib/thumbnail-preview";

/** Unconfirmed storage images use the original immediately. Bundled or verified
 * small covers fall back to their original once; no broken-image loop.
 * Recover from an SSR image error that occurred before React hydrated.
 * P34: with a confirmed 360 px copy and `sizes`, high-density screens get the
 * sharper copy through srcset; without one, only the small copy is offered. */
export function SmallPdfImage({
  src,
  verifiedSmallSrc,
  verifiedMediumSrc,
  sizes,
  onUnavailable,
  ...props
}: Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src" | "onError" | "srcSet"> & {
  src: string;
  verifiedSmallSrc?: string | null;
  verifiedMediumSrc?: string | null;
  onUnavailable: () => void;
}) {
  const [failedSmall, setFailedSmall] = useState<string | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const reported = useRef<{ image: HTMLImageElement; url: string } | null>(null);
  const small = smallThumbnailUrl(src, verifiedSmallSrc);
  const original = Boolean(small && failedSmall === small);
  const imageSrc = original || !small ? src : small;
  const srcSet =
    !original && small && sizes
      ? thumbnailSrcSet(small, mediumThumbnailUrl(src, small, verifiedMediumSrc))
      : undefined;

  const handleFailure = (image: HTMLImageElement) => {
    if (image.getAttribute("src") !== imageSrc) return;
    if (reported.current?.image === image && reported.current.url === imageSrc) return;
    reported.current = { image, url: imageSrc };
    if (!original && small) setFailedSmall(small);
    else onUnavailable();
  };

  useEffect(() => {
    const image = imageRef.current;
    if (image?.complete && image.naturalWidth === 0) handleFailure(image);
  });

  return (
    <img
      {...props}
      ref={imageRef}
      sizes={srcSet ? sizes : undefined}
      srcSet={srcSet}
      src={imageSrc}
      onError={(event) => handleFailure(event.currentTarget)}
      onLoad={(event) => {
        reported.current = null;
        props.onLoad?.(event);
      }}
    />
  );
}
