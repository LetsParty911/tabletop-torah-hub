import type { AnnouncementBanner } from "@/integrations/supabase/api.functions";
import { renameLegacySeriesText } from "./tftt-originals";

export type AnnouncementDisplay = {
  text: string;
  linkUrl: string | null;
  linkLabel: string | null;
  isExternal: boolean;
  /** A standing shortcut (printing your picks) rather than news: shown plainly, without "NEW". */
  shortcut: boolean;
};

const PACKET_SHORTCUT = /print (your|my) picks|my shabbos table|one pdf/i;

/** Pure: what the homepage banner shows for the admin-saved setting, or null to hide it. */
export function resolveAnnouncementDisplay(banner: AnnouncementBanner | null | undefined): AnnouncementDisplay | null {
  if (!banner || !banner.enabled || !banner.text || !banner.text.trim()) return null;
  // Normalize public display names only; keep the admin-saved text and URLs untouched.
  const saved = renameLegacySeriesText(banner.text.trim());
  const shortcut = PACKET_SHORTCUT.test(saved);
  // A shortcut stays on the page week after week, so a "NEW:" lead-in would soon be untrue.
  const text = shortcut ? saved.replace(/^\s*new\s*[:!\-–—]\s*/i, "") || saved : saved;
  const hasConfiguredLink = Boolean(banner.linkUrl && banner.linkLabel);
  const emailReminder = /email|reminder|subscribe/i.test(text);
  const linkUrl = hasConfiguredLink ? banner.linkUrl! : emailReminder ? "#weekly-email-signup" : null;
  const linkLabel = hasConfiguredLink ? renameLegacySeriesText(banner.linkLabel!) : emailReminder ? "Subscribe" : null;
  const show = Boolean(linkUrl && linkLabel);
  return {
    text,
    linkUrl: show ? linkUrl : null,
    linkLabel: show ? linkLabel : null,
    isExternal: Boolean(show && linkUrl!.startsWith("http")),
    shortcut,
  };
}
