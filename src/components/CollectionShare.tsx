import { useState } from "react";
import { absoluteUrl } from "@/lib/site-url";
import { trackFp } from "@/lib/first-party-analytics";

export function CollectionShare({ path, title }: { path: string; title: string }) {
  const [status, setStatus] = useState("");
  const url = absoluteUrl(path);
  const share = `https://wa.me/?text=${encodeURIComponent(`${title}: ${url}`)}`;
  return <div className="mt-4 flex flex-wrap items-center justify-center gap-2" aria-label="Share this collection">
    <a href={share} target="_blank" rel="noopener noreferrer" onClick={() => trackFp("share_click", { metadata: { placement: "reading_library", share_method: "whatsapp", target_path: path } })} className="inline-flex min-h-11 items-center rounded-full border border-accent/40 px-4 text-sm font-semibold text-primary hover:bg-accent/10">Share on WhatsApp</a>
    <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(url); setStatus("Link copied."); trackFp("share_click", { metadata: { placement: "reading_library", share_method: "copy_link", target_path: path } }); } catch { setStatus("Copy the address from your browser."); } }} className="min-h-11 rounded-full border border-accent/40 px-4 text-sm font-semibold text-primary hover:bg-accent/10">Copy link</button>
    <span className="w-full text-center text-sm text-muted-foreground" role="status">{status}</span>
  </div>;
}
