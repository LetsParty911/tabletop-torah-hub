import { z } from "zod";

export const WELCOME_SEEN_KEY = "tftt:welcome-to-our-table-seen-v1";
export const WELCOME_MIN_MS = 12000;
export const WELCOME_SCROLL_PX = 240;
export const WELCOME_MAX_MS = 180000;
export function isFeedbackHash(hash: string): boolean { return hash.replace(/^#/, "") === "visitor-feedback"; }
export const SOURCE_LABELS = {
  friend: "Friend or family member",
  shul: "Shul or printed publication",
  whatsapp: "WhatsApp",
  email: "Email",
  ourkehilla: "OurKehilla",
  search: "Google or online search",
  other: "Other",
} as const;
export const SOURCES = ["friend","shul","whatsapp","email","ourkehilla","search","other"] as const;
export const METRICS = ["invitation_shown","form_opened","audio_played"] as const;
export const STATUSES = ["new","reviewed","responded"] as const;
export const feedbackSchema = z.object({
  id: z.string().uuid(),
  location: z.string().trim().max(160).default(""),
  source: z.enum(SOURCES).or(z.literal("")).default(""),
  message: z.string().trim().max(2000).default(""),
  name: z.string().trim().max(120).default(""),
  email: z.string().trim().max(254).refine((s) => !s || z.email().safeParse(s).success, "Enter a valid email address.").default(""),
  website: z.string().max(300).default(""),
}).refine((v) => Boolean(v.location || v.source || v.message || v.name || v.email), { message: "Please share at least one detail." });

export type FeedbackInput = z.input<typeof feedbackSchema>;
export type FeedbackMetric = typeof METRICS[number];
export type FeedbackSettings = { enabled: boolean; invite_enabled: boolean; email_alerts: boolean; audio_enabled: boolean };
export type FeedbackRow = { id: string; created_at: string; location: string|null; source: typeof SOURCES[number]|null; message: string|null; name: string|null; email: string|null; status: typeof STATUSES[number]; alert_status: string };
export type FeedbackSummary = { total: number; new: number; sources: Partial<Record<typeof SOURCES[number],number>>; events: Partial<Record<FeedbackMetric,number>> };
export const DEFAULT_FEEDBACK_SETTINGS: FeedbackSettings = { enabled:false, invite_enabled:true, email_alerts:false, audio_enabled:false };
export const EMPTY_FEEDBACK_SUMMARY: FeedbackSummary = { total:0, new:0, sources:{}, events:{} };
export const WELCOME_TRANSCRIPT = "Shalom Aleichem! I'm Daniel Kaplan, and I'd like to personally welcome you to Torah For The Table. Our mission is to enrich Shabbos tables everywhere with meaningful Divrei Torah for children and the entire family. We'd love to hear how you found us, where you're from, and what you think of our website. Thank you for visiting, and welcome to our table!";
export function isWelcomePath(path: string): boolean {
  return path === "/" || /^\/(archive|originals|publications|divrei-torah-parsha|parsha|hidden-gems|brief-insights|yom-tov)(\/|$)/.test(path);
}
export function canInvite(input:{ elapsed: number; engaged: boolean; seen: boolean; visible: boolean; busy: boolean }): boolean {
  return input.elapsed >= WELCOME_MIN_MS && input.elapsed <= WELCOME_MAX_MS && input.engaged && !input.seen && input.visible && !input.busy;
}
