// Deterministic, reporting-only traffic confidence classification.
//
// This is computed at report time from canonical session aggregates. Nothing is
// written back to the event rows: raw data is never stamped with a verdict, so
// the rules can be revised without rewriting history.
//
// The labels describe how confident the *reporting* is that a session came from
// a real reader. They never claim to identify a person.

export type TrafficConfidence =
  | "high_confidence_human"
  | "likely_human"
  | "uncertain"
  | "suspected_automation"
  | "internal_test";

// THE visitor classification policy. Every report that counts visitors applies
// this file through classifySessions (human-sessions.ts). Do not re-implement
// these rules in a report or a loader; add them here.

export type ConfidenceInput = {
  /** Server-verified internal/test device, or known Lovable editor traffic. */
  internal: boolean;
  /** Matched an explicit automation rule (burst, impossible cadence, incident). */
  flaggedAutomation: boolean;
  /** Network belongs to known cloud/security infrastructure (see INFRASTRUCTURE_ORGANIZATIONS). */
  infrastructureNetwork?: boolean;
  /** Observed email-scanner referrer combined with a matching datacenter network. */
  suspectedEmailScanner?: boolean;
  /** The owner's one excluded network location (see isOwnerExcludedNetwork). */
  ownerExcludedNetwork?: boolean;
  /** Open PDF taps faster than a person can make them (see hasOpenPdfBurst). */
  openPdfBurst?: boolean;
  /** A fresh one-page direct desktop session with only sub-100ms passive evidence. */
  rapidPassiveStart?: boolean;
  /** Observed rotating Tencent session with rapid passive-only evidence. */
  rotatingTencent?: boolean;
  /** At least 20 publication clicks within five seconds without human signal or heartbeat. */
  rapidPublicationBurst?: boolean;
  /** P36: quick clicks with no human signal, heartbeat or scrolling (see bot-patterns.ts). */
  quickClickNoSignal?: boolean;
  /** P36: the exact Cloudflare Windows Chrome 152 robot-group signature (see bot-patterns.ts). */
  cloudflareRobotGroup?: boolean;
  /** P36b: visit to a broken /view/ address (sitemap crawler). */
  malformedViewVisit?: boolean;
  /** A real mobile reader behind a privacy relay, shown by several kinds of activity. */
  corroboratedMobileRelay?: boolean;
  /** An explicit human_signal event was recorded. */
  humanSignal: boolean;
  /** A download, PDF open, click, search, chooser or My Table action. */
  meaningfulIntent: boolean;
  pageviews: number;
  /** Number of distinct navigated paths; reloading one URL cannot establish multi-page reading. */
  distinctPagePaths?: number;
  /** Rendered publication cards seen in the session. */
  impressions: number;
  durationMs: number;
};

/**
 * Cloud hosting / security-scanning networks. A real reader can browse through
 * these (corporate VPNs, secure DNS), so only a deliberate action (meaningful
 * intent) can qualify such a session for headline counts. Passive signals —
 * a generic human_signal, page views, impressions, heartbeats or dwell time —
 * are NOT sufficient on these networks (2026-10-16 Azure passive-session fix).
 *
 * Needles are matched against the normalized organization name (lowercase,
 * commas removed, whitespace collapsed). Keep them narrow: never add a bare
 * vendor name such as "google" or a consumer ISP like "verizon business".
 */
export const INFRASTRUCTURE_ORGANIZATIONS = [
  "amazon.com",
  "amazon technologies",
  "amazon data services",
  "cisco opendns",
  "cloudflare",
  "fastly",
  "latitude.sh",
  "microsoft corporation",
  "microsoft azure",
  "azure cloud",
  "google cloud",
  "digitalocean",
  "hetzner online",
  "ovh sas",
  "ovh hosting",
  "ovhcloud",
  "leaseweb",
  "oracle cloud",
  "oracle public cloud",
  "alibaba cloud",
  "alicloud",
];

export function normalizeOrganization(org: string | null | undefined): string {
  return org?.trim().toLowerCase().replace(/,/g, "").replace(/\s+/g, " ") ?? "";
}

/**
 * The owner's established exclusion (first applied 2026-10-16 in the analytics
 * database view): traffic from Microsoft Corporation located in Des Moines,
 * Iowa, on any device (computer, phone or unknown). All four values must match;
 * no other place is excluded. It affects analytics only, never access.
 */
export function isOwnerExcludedNetwork(at: {
  city?: string | null;
  region?: string | null;
  country?: string | null;
  organization?: string | null;
}): boolean {
  return (
    at.city?.trim().toLowerCase() === "des moines" &&
    at.region?.trim().toLowerCase() === "iowa" &&
    at.country?.trim().toUpperCase() === "US" &&
    normalizeOrganization(at.organization) === "microsoft corporation"
  );
}

/** Privacy relays that carry ordinary phone browsing (e.g. iCloud Private Relay). */
export function isMobileRelayOrganization(org: string | null | undefined): boolean {
  return /cloudflare|fastly/.test(normalizeOrganization(org));
}

export function isInfrastructureOrganization(org: string | null | undefined): boolean {
  const value = normalizeOrganization(org);
  if (!value) return false;
  return INFRASTRUCTURE_ORGANIZATIONS.some((needle) => value.includes(needle));
}

/**
 * Networks used by the site builder's own automated checks (owner-identified
 * on 2026-12-23: commissioned test visits arrived with an ordinary browser
 * signature and no referrer, so only the network name tells them apart).
 * Matched as the WHOLE normalized organization name, never as a fragment, and
 * never by country, region, city, browser or device.
 */
export const QA_TEST_ORGANIZATIONS: readonly string[] = ["lovable infra", "lovable sandbox"];

export function isQaTestOrganization(org: string | null | undefined): boolean {
  const value = normalizeOrganization(org);
  return value !== "" && QA_TEST_ORGANIZATIONS.includes(value);
}

/**
 * Darka Agent's own server, which runs the owner's commissioned site checks
 * (owner-approved 2026-12-30). Matched as the EXACT address only: never a
 * neighbouring address, the network (AS20473), the city or the provider.
 * Reporting-only: visits from it are still served and stored like any other.
 */
export const DARKA_AGENT_IPS: readonly string[] = ["45.63.18.99"];

export function isDarkaAgentAddress(ip: string | null | undefined): boolean {
  if (typeof ip !== "string") return false;
  const value = ip
    .trim()
    .toLowerCase()
    .replace(/^::ffff:/, "");
  return value !== "" && DARKA_AGENT_IPS.includes(value);
}

/**
 * Why a session was set aside as internal / test. Reporting-only: nothing is
 * written back to the rows, and every raw event stays available for audits.
 */
export type InternalOrigin = "owner_device" | "owner_confirmed_qa" | "qa_automation" | "preview";

export const INTERNAL_ORIGIN_LABELS: Record<InternalOrigin, string> = {
  owner_device: "Owner devices",
  owner_confirmed_qa: "Owner-confirmed test visits",
  qa_automation: "Builder QA and automated checks",
  preview: "Editor preview",
};

export type InternalOriginCounts = Record<InternalOrigin, number>;

export function emptyInternalOriginCounts(): InternalOriginCounts {
  return { owner_device: 0, owner_confirmed_qa: 0, qa_automation: 0, preview: 0 };
}

// Strongest evidence first: a signed owner-device marker outranks a network name.
const INTERNAL_ORIGIN_PRIORITY: readonly InternalOrigin[] = [
  "owner_device", "owner_confirmed_qa", "qa_automation", "preview",
];

/** Keeps the stronger of two reasons so one session is counted under one origin. */
export function strongerInternalOrigin(
  current: InternalOrigin | null,
  next: InternalOrigin,
): InternalOrigin {
  if (!current) return next;
  return INTERNAL_ORIGIN_PRIORITY.indexOf(next) < INTERNAL_ORIGIN_PRIORITY.indexOf(current) ? next : current;
}

/**
 * Observed Nov 5 email-link scan: the EXACT Shopfeed tracking referrer
 * combined with a Microsoft/Amazon cloud network. Neither attribution
 * alone nor cloud hosting alone justifies labeling a reader automated.
 *
 * No blanket blocks for *.shopfeed.com, Outlook Safe Links, corporate
 * VPNs, browsers, or geographic regions.
 */
export function isSuspiciousEmailScannerOrigin(
  referrerHost: string | null | undefined,
  organization: string | null | undefined,
): boolean {
  if (referrerHost?.trim().toLowerCase() !== "r.email1.shopfeed.com") return false;
  const org = normalizeOrganization(organization);
  return [
    "microsoft corporation",
    "microsoft azure",
    "azure cloud",
    "amazon.com",
    "amazon technologies",
    "amazon data services",
  ].some((needle) => org.includes(needle));
}

/** Low-signal: at most one page, no card impressions, under 30 seconds. */
export const INFRASTRUCTURE_MAX_DURATION_MS = 30_000;

export const CONFIDENCE_LABELS: Record<TrafficConfidence, string> = {
  high_confidence_human: "High-confidence human",
  likely_human: "Likely human",
  uncertain: "Uncertain",
  suspected_automation: "Suspected automation",
  internal_test: "Internal / test",
};

export const CONFIDENCE_EXPLANATIONS: Record<TrafficConfidence, string> = {
  high_confidence_human:
    "An explicit human interaction signal was recorded alongside a deliberate Torah action.",
  likely_human:
    "Evidence of human-like interaction, a deliberate site action, or navigation across distinct pages. This is not proof that a PDF was opened or read.",
  uncertain:
    "The visit was recorded without enough reliable evidence to qualify as a reader. On a suspected email-security scan, or a burst of Open PDF taps faster than a person can make, a click is not proof of human readership.",
  suspected_automation:
    "The session matched a specific automation pattern without a deliberate action, or came from the one network location the owner excluded. Rows are kept; they are set aside from headline counts.",
  internal_test:
    "The visit came from a device marked internal by an administrator, an owner-confirmed test visit, the builder's own automated checks, or the editor preview.",
};

/**
 * Classification order matters:
 * 1. internal always wins;
 * 2. the owner's excluded network location and the Cloudflare robot group
 *    signature (P36) are set aside;
 * 3. a narrowly observed email-scanner origin cannot qualify from simulated
 *    clicks or scrolling (passive = suspected, interactive = uncertain);
 * 4. an impossible Open PDF or rapid publication-click burst, or a quick click
 *    with no human signal, heartbeat or scrolling (P36), is uncertain;
 * 5. deliberate actions protect other sessions, including cloud networks;
 * 6. on known cloud/security infrastructure without a deliberate action, a
 *    corroborated mobile privacy-relay reader is likely human; automation
 *    matches and short one-page sessions are suspected_automation, everything
 *    else uncertain (uncounted);
 * 7. other networks require humanSignal, deliberate action, or sustained
 *    navigation across distinct paths. Reloads alone are not reading evidence.
 */
export function classifySession(input: ConfidenceInput): TrafficConfidence {
  if (input.internal) return "internal_test";
  if (input.ownerExcludedNetwork || input.rotatingTencent || input.cloudflareRobotGroup || input.malformedViewVisit) return "suspected_automation";

  // Headless email-link scanners can execute JS, scroll, and click publications.
  // Preserve the events for auditing, but do not call these sessions human.
  if (input.suspectedEmailScanner)
    return input.meaningfulIntent || input.humanSignal ? "uncertain" : "suspected_automation";

  if (input.openPdfBurst || input.rapidPassiveStart || input.rapidPublicationBurst || input.quickClickNoSignal)
    return "uncertain";

  if (input.meaningfulIntent) return input.humanSignal ? "high_confidence_human" : "likely_human";

  if (input.infrastructureNetwork) {
    if (input.corroboratedMobileRelay) return "likely_human";
    if (input.flaggedAutomation) return "suspected_automation";
    if (
      !input.humanSignal &&
      input.pageviews <= 1 &&
      input.impressions === 0 &&
      input.durationMs < INFRASTRUCTURE_MAX_DURATION_MS
    )
      return "suspected_automation";
    return "uncertain";
  }

  if (input.humanSignal) return "likely_human";
  if (input.flaggedAutomation) return "suspected_automation";

  // Only genuinely distinct navigated URLs qualify as sustained browsing.
  // Repeated page_view events on the same URL, impressions and heartbeat
  // samples must not promote a passive session to a likely-human visitor.
  const distinctPaths = input.distinctPagePaths ?? 0;
  if (distinctPaths >= 3 && input.durationMs >= 30_000) return "likely_human";
  if (distinctPaths >= 2 && input.impressions > 0 && input.durationMs >= 10_000)
    return "likely_human";

  return "uncertain";
}

export type ConfidenceCounts = Record<TrafficConfidence, number>;

export function emptyConfidenceCounts(): ConfidenceCounts {
  return {
    high_confidence_human: 0,
    likely_human: 0,
    uncertain: 0,
    suspected_automation: 0,
    internal_test: 0,
  };
}

/**
 * Diagnostic only. Two visitor IDs that share network evidence are reported as a
 * *possible* relationship and are never merged: a shared carrier NAT, office
 * network or VPN exit produces exactly the same evidence as one person on two
 * devices.
 */
export type PossibleRelationship = {
  visitorIds: string[];
  sharedEvidence: string;
  verdict: "possible relationship" | "insufficient evidence";
  note: string;
};

export function describePossibleRelationship(
  visitorIds: string[],
  sharedEvidence: string,
  supportingSignals: number,
): PossibleRelationship {
  return {
    visitorIds,
    sharedEvidence,
    verdict: supportingSignals >= 2 ? "possible relationship" : "insufficient evidence",
    note: "Diagnostic only. Visitor IDs are never merged on network or device evidence.",
  };
}
