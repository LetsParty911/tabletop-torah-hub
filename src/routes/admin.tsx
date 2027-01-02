import { frankenhuisUploadTitleError, isFrankenhuisUploadSlot, usesFilenameSuggestedTitle, linkedIndividualChecklistPublicationId, suggestedPdfUploadTitle, usesIndividualPdfTitle } from "@/lib/pdf-display-title";
import { originalPublicationError, requiredOriginalSeries } from "@/lib/original-upload-validation";
import { publicationQualityError } from "@/lib/publication-quality";
import { createFileRoute, Link } from "@tanstack/react-router";
import AdminMiniDashboard from "@/components/AdminMiniDashboard";
import SubscribersManager, { type Subscriber } from "@/components/admin/SubscribersManager";
import UploadPdfForm from "@/components/admin/UploadPdfForm";
import OriginalCoverManager from "@/components/admin/OriginalCoverManager";
import { HiddenGemsEditor } from "@/components/admin/HiddenGemsEditor";
import { ParshaAudioBookAdmin } from "@/components/admin/ParshaAudioBookAdmin";
import SimpleBannerForm from "@/components/admin/SimpleBannerForm";
import WhatsNewPopupForm from "@/components/admin/WhatsNewPopupForm";
import ParshaOverrideForm from "@/components/admin/ParshaOverrideForm";
import ThursdayProgressForm from "@/components/admin/ThursdayProgressForm";
import WeeklyChecklistSection from "@/components/admin/WeeklyChecklistSection";
import ManageChecklistSourcesSection from "@/components/admin/ManageChecklistSourcesSection";
import PdfListSection from "@/components/admin/PdfListSection";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NotificationsSection } from "@/components/admin/NotificationsSection";
import VisitorActivitySection from "@/components/admin/VisitorActivitySection";
import BlockedVisitsSection from "@/components/admin/BlockedVisitsSection";
import VpnTrackingSection from "@/components/admin/VpnTrackingSection";
import VideoEngagementSection from "@/components/admin/VideoEngagementSection";
import MaintenanceModeControl from "@/components/admin/MaintenanceModeControl";
import React, { useEffect, useRef, useState } from "react";
import {
  fetchSubscriberList,
  refreshAdminDashboard,
  type SubscribersLoadStatus,
} from "@/lib/admin-subscribers-load";
import { useAuth } from "@/hooks/use-auth";
import {
  adminListPdfs,
  adminUploadPdf,
  adminUploadPdfThumb,
  listCanonicalPublications,
  adminReplacePdfFile,
  adminRecompressExistingPdf,
  adminTogglePublished,
  adminBulkPublish,
  adminDeletePdf,
  adminSetParshaOverride,
  adminListSubscribers,
  adminDeleteSubscribers,
  adminListWeeklySkips,
  adminAddWeeklySkip,
  adminRemoveWeeklySkip,
  checkIsAdmin,
  adminListChecklistSources,
  adminAddChecklistSource,
  adminUpdateChecklistSource,
  adminDeleteChecklistSource,
  adminListContactMessages,
  adminDeleteContactMessage,
  getAnnouncementBanner,
  adminSetAnnouncementBanner,
  getThursdayProgress,
  adminSetThursdayProgress,
  getWhatsNewBanner,
  adminSetWhatsNewBanner,
  getWhatsNewPopup,
  adminSetWhatsNewPopup,
  getLiveCurrentParsha,
  adminGenerateSummary,
  adminGeneratePublicationMeta,
  adminListPdfsMissingDescription,
  adminUpdatePdfMeta,
} from "@/integrations/supabase/api.functions";
import { getParshaOverride } from "@/integrations/supabase/api.functions";
import { hebcalToParshaKey, PARSHIYOS } from "@/lib/parshiyos";
import {
  publicationForTitle,
} from "@/lib/badges";

import { getCurrentJewishYear } from "@/lib/jewish-year";
import { editableParshaOverride } from "@/lib/parsha-override";

// Mobile browsers (esp. Android Chrome) invalidate the picked file handle after a
// short time or when the source app releases it, which makes a later
// file.arrayBuffer() throw NotReadableError. Copy the bytes into memory as soon as
// the file is chosen so the upload never depends on the original handle.
async function snapshotPickedFile(f: File): Promise<File> {
  const buf = await f.arrayBuffer();
  return new File([buf], f.name, { type: f.type || "application/pdf" });
}

const FILE_READ_HINT =
  "Could not read the selected file. Please tap Choose File and pick the PDF again (saving it to your device first helps on phones).";


export const Route = createFileRoute("/admin")({
  component: AdminPage,
  head: () => ({ meta: [
    { title: "Admin — Torah for the Table" },
    { name: "description", content: "Private publication management, analytics and reporting for Torah for the Table administrators." },
    { property: "og:title", content: "Admin — Torah for the Table" },
    { property: "og:description", content: "Private publication management, analytics and reporting for Torah for the Table administrators." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex, nofollow" },
  ] }),
});

import { formatTypeLabel } from "@/lib/format-labels";
import { matchesSource, normalizeTitleKey } from "@/lib/publication-identity";
import {
  type PdfRow,
  AUDIENCE_OPTIONS,
  FORMAT_TYPE_OPTIONS,
  CONTENT_TYPE_OPTIONS,
  BADGE_OPTIONS,
} from "@/lib/pdf-constants";
export type { PdfRow };
export { AUDIENCE_OPTIONS, FORMAT_TYPE_OPTIONS, CONTENT_TYPE_OPTIONS, BADGE_OPTIONS };

import { VisitorFeedbackPanel } from "@/components/admin/VisitorFeedbackPanel";

type ContactMessageRow = {
  id: string;
  name: string | null;
  email: string;
  message: string;
  created_at: string;
};

const PARSHA_PREFIX_RE = /^(parshas|parashat|parsha)\s+/i;
const PARSHA_VARIANT_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bvayera\b/g, "vayeira"],
  [/\bvayeitzei\b/g, "vayetzei"],
  [/\bachrei\b/g, "acharei"],
  [/\bmot\b/g, "mos"],
  [/\bshmini\b/g, "shemini"],
  [/\bsimchat\b/g, "simchas"],
  [/\bsukkot\b/g, "sukkos"],
  [/\bshavuot\b/g, "shavuos"],
  [/\bbechukotai\b/g, "bechukosai"],
  [/\bchukat\b/g, "chukas"],
  [/\bmatot\b/g, "matos"],
  [/\bvaetchanan\b/g, "vaeschanan"],
  [/\bvayelech\b/g, "vayeilech"],
  [/\bshlach\b/g, "shelach"],
  [/\btoldot\b/g, "toldos"],
  [/\bbereshit\b/g, "bereishis"],
  [/\bshemot\b/g, "shemos"],
  [/\bchayei\s+sara\b/g, "chayei sarah"],
  [/\bki\s+teitzei\b/g, "ki seitzei"],
  [/\bki\s+tavo\b/g, "ki savo"],
  [/\bhaazinu\b/g, "haazinu"],
];


const toParshaComparableKey = (value: string) => {
  let normalized = value
    .normalize("NFKD")
    .replace(PARSHA_PREFIX_RE, "")
    .replace(/[’'`]/g, "")
    .replace(/\s*-\s*/g, "-")
    .replace(/[^a-zA-Z\s-]/g, " ")
    .toLowerCase()
    .trim();

  for (const [pattern, replacement] of PARSHA_VARIANT_REPLACEMENTS) {
    normalized = normalized.replace(pattern, replacement);
  }

  return normalized.replace(/[\s-]+/g, "");
};

const normalizeParshaSelection = (value: string | null | undefined) => {
  if (!value) return null;

  const cleaned = value.replace(PARSHA_PREFIX_RE, "").trim();
  const direct = PARSHIYOS.find((p) => p.toLowerCase() === cleaned.toLowerCase());
  if (direct) return direct;

  const hebcalNormalized = hebcalToParshaKey(cleaned);
  const exactHebcal = PARSHIYOS.find(
    (p) => p.toLowerCase() === hebcalNormalized.toLowerCase(),
  );
  if (exactHebcal) return exactHebcal;

  const targetKeys = [toParshaComparableKey(cleaned), toParshaComparableKey(hebcalNormalized)];
  return (
    PARSHIYOS.find((p) =>
      targetKeys.some((targetKey) => targetKey && toParshaComparableKey(p) === targetKey),
    ) ?? null
  );
};

// Checklist matching lives in @/lib/publication-identity: it prefers the
// publication_id foreign key and only falls back to normalized titles.

// Converts a stored ISO timestamp into the "YYYY-MM-DDTHH:mm" shape a
// <input type="datetime-local"> expects, in the browser's local time.
function isoToDatetimeLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

function AdminPage() {
  const { session, loading, signInWithGoogle, signOut } = useAuth();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [pdfs, setPdfs] = useState<PdfRow[]>([]);
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [subscribersStatus, setSubscribersStatus] = useState<SubscribersLoadStatus>("idle");
  const [subscribersError, setSubscribersError] = useState<string | null>(null);
  const subscribersReqId = useRef(0);
  const [contactMessages, setContactMessages] = useState<ContactMessageRow[]>([]);
  const [contactMessagesError, setContactMessagesError] = useState<string | null>(null);
  const [override, setOverride] = useState<string>("");
  const [staleOverride, setStaleOverride] = useState<string | null>(null);
  const [explicitOverride, setExplicitOverride] = useState(false);
  const [annEnabled, setAnnEnabled] = useState(false);
  const [annText, setAnnText] = useState("");
  const [annLinkUrl, setAnnLinkUrl] = useState("");
  const [annLinkLabel, setAnnLinkLabel] = useState("");
  const [progressFillStep, setProgressFillStep] = useState<0 | 25 | 50 | 75 | 95 | 100>(25);
  const [progressEtaLocal, setProgressEtaLocal] = useState("");
  const [wnEnabled, setWnEnabled] = useState(false);
  const [wnText, setWnText] = useState("");
  const [wnLinkUrl, setWnLinkUrl] = useState("");
  const [wnLinkLabel, setWnLinkLabel] = useState("");
  // What's New Popup
  type WnpItem = { title: string; description: string; linkUrl: string; linkLabel: string };
  const emptyItem = (): WnpItem => ({ title: "", description: "", linkUrl: "", linkLabel: "" });
  const [wnpEnabled, setWnpEnabled] = useState(false);
  const [wnpHeading, setWnpHeading] = useState("What's New");
  const [wnpItems, setWnpItems] = useState<WnpItem[]>([emptyItem()]);
  const [wnpVersion, setWnpVersion] = useState<string>("0");
  const [busy, setBusy] = useState(false);
  const [yearFilter, setYearFilter] = useState<string>("all");
  const [showAllPdfs, setShowAllPdfs] = useState(true);

  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  // Checklist sources (admin-managed)
  type ChecklistSource = {
    id: string;
    title: string;
    active: boolean;
    sort_order: number;
    created_at: string;
    publication_id?: string | null;

  };
  const [sources, setSources] = useState<ChecklistSource[]>([]);
  const [newSourceTitle, setNewSourceTitle] = useState("");

  // Upload form
  const [parshaKey, setParshaKey] = useState<string>("");
  const [parshaUserTouched, setParshaUserTouched] = useState(false);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  // Upload intent: the form has two explicit actions (Upload & Publish /
  // Save as Draft) instead of an ambiguous checkbox. uploadAction tracks
  // which one is in flight; uploadResult is the persistent confirmation.
  const [uploadAction, setUploadAction] = useState<"publish" | "draft" | null>(null);
  const [uploadResult, setUploadResult] = useState<{
    id: string;
    title: string;
    parsha: string;
    jewishYear: number;
    published: boolean;
  } | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploadPublication, setUploadPublication] = useState<string>("");
  // Canonical publications (publications table). Empty before the migration runs,
  // in which case the Title field falls back to free text.
  type CanonicalPub = {
    id: string;
    name: string;
    publisher: string | null;
    default_audience: string | null;
    default_format_type: string | null;
    default_description?: string | null;
    sort_order: number;
    active: boolean;
  };
  const [canonicalPubs, setCanonicalPubs] = useState<CanonicalPub[]>([]);
  const [publicationId, setPublicationId] = useState<string>("");
  const [titleFreeText, setTitleFreeText] = useState(false);
  const [uploadPublicationTouched, setUploadPublicationTouched] = useState(false);
  const [uploadDescription, setUploadDescription] = useState("");
  const [uploadAudience, setUploadAudience] = useState<string>("");
  const [uploadFeaturedSlot, setUploadFeaturedSlot] = useState<string>("");
  const [uploadFormatType, setUploadFormatType] = useState<string>("");
  const [uploadPageCount, setUploadPageCount] = useState<string>("");
  const [uploadBadge, setUploadBadge] = useState<string>("");
  // Reveals the audience / format / description overrides beneath the publication picker.
  const [showUploadDetails, setShowUploadDetails] = useState(false);

  // Inline metadata editor state (per row) — publication / title / subtitle
  const [editMetaTitle, setEditMetaTitle] = useState("");
  const [editMetaSubtitle, setEditMetaSubtitle] = useState("");
  const [editMetaPublication, setEditMetaPublication] = useState<string>("");
  const [editMetaDescription, setEditMetaDescription] = useState("");
  const [editMetaAudience, setEditMetaAudience] = useState<string>("");
  const [editMetaFeaturedSlot, setEditMetaFeaturedSlot] = useState<string>("");
  const [editMetaFormatType, setEditMetaFormatType] = useState<string>("");
  const [editMetaContentType, setEditMetaContentType] = useState<string>("");
  const [editMetaPageCount, setEditMetaPageCount] = useState<string>("");
  const [editMetaBadge, setEditMetaBadge] = useState<string>("");
  const [savingMeta, setSavingMeta] = useState(false);

  // Inline "Replace PDF" editor state (per row)
  const [editingPdfId, setEditingPdfId] = useState<string | null>(null);
  const [replaceFile, setReplaceFile] = useState<File | null>(null);
  const [replacing, setReplacing] = useState(false);

  // Summary generation state (per row)
  const [generatingSummaryId, setGeneratingSummaryId] = useState<string | null>(null);

  // Backfill-compression state (per row) - see adminRecompressExistingPdf.
  const [recompressingId, setRecompressingId] = useState<string | null>(null);
  const [recompressResult, setRecompressResult] = useState<
    | { id: string; changed: true; originalBytes: number; newBytes: number }
    | { id: string; changed: false; originalBytes: number; newBytes: number }
    | { id: string; error: string }
    | null
  >(null);

  const handleRecompressPdf = async (id: string) => {
    if (!accessToken || recompressingId) return;
    setRecompressingId(id);
    setRecompressResult(null);
    try {
      const r = await adminRecompressExistingPdf({ data: { accessToken, id } });
      if (r.changed) {
        const decoded = atob(r.candidateBase64);
        const bytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "compression-preview.pdf";
        document.body.appendChild(link);
        try {
          link.click();
        } finally {
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60_000);
        }
        setRecompressResult({ id, changed: true, originalBytes: r.originalBytes, newBytes: r.newBytes });
      } else {
        setRecompressResult({ id, changed: false, originalBytes: r.originalBytes, newBytes: r.newBytes });
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Unknown error";
      setRecompressResult({ id, error: detail });
    } finally {
      setRecompressingId(null);
    }
  };
  const [summaryModal, setSummaryModal] = useState<
    | { kind: "success"; title: string; summary: string; contentType: string | null }
    | { kind: "error"; title: string; error: string }
    | null
  >(null);

  const handleGenerateSummary = async (row: PdfRow) => {
    if (!accessToken || generatingSummaryId) return;
    setGeneratingSummaryId(row.id);
    try {
      // Run summary + publication metadata in parallel.
      const [r, meta] = await Promise.all([
        adminGenerateSummary({ data: { accessToken, id: row.id } }),
        adminGeneratePublicationMeta({ data: { accessToken, id: row.id } }).catch((e) => ({
          ok: false as const,
          id: row.id,
          error: e instanceof Error ? e.message : "meta failed",
        })),
      ]);
      // Merge results into the row.
      setPdfs((prev) =>
        prev.map((p) => {
          if (p.id !== row.id) return p;
          const next = { ...p };
          if (r.ok) {
            next.summary_quick = r.summary_quick;
            next.content_type = r.content_type;
          }
          if (meta.ok) {
            if (meta.description) next.description = meta.description;
            if (meta.audience) (next as any).audience = meta.audience;
            if (meta.format_type) (next as any).format_type = meta.format_type;
            if (meta.page_count != null) (next as any).page_count = meta.page_count;
          }
          return next;
        }),
      );
      // If this row is currently in edit mode, pre-fill any empty fields
      // so the admin can review before saving.
      if (editingPdfId === row.id && meta.ok) {
        if (meta.description) setEditMetaDescription((prev) => prev || meta.description || "");
        if (meta.audience) setEditMetaAudience((prev) => prev || meta.audience || "");
        if (meta.format_type) setEditMetaFormatType((prev) => prev || meta.format_type || "");
        if (meta.page_count != null)
          setEditMetaPageCount((prev) => prev || String(meta.page_count));
      }
      if (r.ok) {
        setSummaryModal({
          kind: "success",
          title: row.title,
          summary: r.summary_quick ?? "(no summary returned)",
          contentType: r.content_type,
        });
      } else {
        setSummaryModal({ kind: "error", title: row.title, error: r.error });
      }
    } catch {
      setSummaryModal({
        kind: "error",
        title: row.title,
        error: "Something went wrong generating this summary. Please try again.",
      });
    } finally {
      setGeneratingSummaryId(null);
    }
  };

  // Bulk description generation state
  const [descBulk, setDescBulk] = useState<
    | { status: "idle" }
    | { status: "running"; current: number; total: number; currentTitle: string }
    | {
        status: "done";
        total: number;
        successes: number;
        failures: Array<{ id: string; title: string; error: string }>;
      }
  >({ status: "idle" });

  const handleGenerateAllDescriptions = async () => {
    if (!accessToken) return;
    if (descBulk.status === "running") return;
    let list: Array<{ id: string; title: string }> = [];
    try {
      const r = await adminListPdfsMissingDescription({ data: { accessToken } });
      list = r.rows;
    } catch (e) {
      setDescBulk({
        status: "done",
        total: 0,
        successes: 0,
        failures: [
          {
            id: "",
            title: "(list)",
            error: e instanceof Error ? e.message : "Failed to load list",
          },
        ],
      });
      return;
    }
    if (list.length === 0) {
      setDescBulk({ status: "done", total: 0, successes: 0, failures: [] });
      return;
    }
    const failures: Array<{ id: string; title: string; error: string }> = [];
    let successes = 0;
    for (let i = 0; i < list.length; i++) {
      const row = list[i];
      setDescBulk({
        status: "running",
        current: i + 1,
        total: list.length,
        currentTitle: row.title,
      });
      try {
        const r = await adminGeneratePublicationMeta({ data: { accessToken, id: row.id } });
        if (r.ok) successes++;
        else failures.push({ id: row.id, title: row.title, error: r.error });
      } catch (e) {
        failures.push({
          id: row.id,
          title: row.title,
          error: e instanceof Error ? e.message : "Request failed",
        });
      }
    }
    setDescBulk({ status: "done", total: list.length, successes, failures });
    await refresh();
  };



  const accessToken = session?.access_token ?? null;
  // Admin checklist + upload form intentionally use the LIVE Hebcal parsha
  // (ignoring any display override in settings) so the checklist always
  // tracks the actual current week and rolls forward automatically when the
  // week changes — regardless of stale overrides left in the database.
  const [liveParshaKey, setLiveParshaKey] = useState<string | null>(null);
  const [liveParshaLabel, setLiveParshaLabel] = useState<string>("Loading…");
  const [liveReadingDate, setLiveReadingDate] = useState<string | null>(null);
  const [liveParshaLoading, setLiveParshaLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await getLiveCurrentParsha();
        if (cancelled) return;
        setLiveParshaKey(r.parshaKey);
        setLiveParshaLabel(r.displayLabel);
        setLiveReadingDate(r.shabbosDate);
      } catch {
        // ignore — keep loading label
      } finally {
        if (!cancelled) setLiveParshaLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const currentParshaKey = liveParshaKey;
  const currentParshaLabel = liveParshaLabel;
  const currentParshaLoading = liveParshaLoading;
  const resolvedCurrentParsha =
    normalizeParshaSelection(currentParshaKey) ??
    normalizeParshaSelection(currentParshaLabel);
  const uploadParshaReady = Boolean(resolvedCurrentParsha || parshaUserTouched || !currentParshaLoading);

  // Default the upload form parsha to the current (live) parsha unless the
  // admin has manually changed it.
  useEffect(() => {
    if (parshaUserTouched) return;
    if (!resolvedCurrentParsha) return;
    if (resolvedCurrentParsha !== parshaKey) {
      setParshaKey(resolvedCurrentParsha);
    }
  }, [resolvedCurrentParsha, parshaUserTouched, parshaKey]);

  // Auto-suggest publication from the title unless the admin has touched the field.
  useEffect(() => {
    if (uploadPublicationTouched) return;
    const suggested = publicationForTitle(title) ?? "";
    setUploadPublication(suggested);
  }, [title, uploadPublicationTouched]);

  // Skipped-this-week state, keyed by parsha + jewish_year, persisted in DB.
  const [jewishYear, setJewishYear] = useState<number | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [skippedRawKeys, setSkippedRawKeys] = useState<Map<string, string>>(new Map());

  // Resolve the current Jewish year once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const y = await getCurrentJewishYear();
        if (!cancelled) setJewishYear(y);
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load skips for current parsha + year whenever they change.
  useEffect(() => {
    if (!accessToken || !currentParshaKey || jewishYear == null) {
      setSkipped(new Set());
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const r = await adminListWeeklySkips({
          data: { accessToken, parshaKey: currentParshaKey, jewishYear },
        });
        if (!cancelled) {
          // Stored keys may be legacy (lowercased raw title) or normalized.
          // Index by normalized key so lookups always match, and remember the
          // raw stored key so removal targets the exact stored row.
          const raw = new Map<string, string>();
          const norm = new Set<string>();
          for (const s of r.titleKeys as string[]) {
            const k = normalizeTitleKey(s);
            if (!k) continue;
            norm.add(k);
            raw.set(k, s);
          }
          setSkippedRawKeys(raw);
          setSkipped(norm);
        }
      } catch {
        if (!cancelled) {
          setSkipped(new Set());
          setSkippedRawKeys(new Map());
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accessToken, currentParshaKey, jewishYear]);

  const toggleSkip = async (title: string) => {
    if (!accessToken || !currentParshaKey || jewishYear == null) return;
    const normKey = normalizeTitleKey(title);
    if (!normKey) return;
    const prev = new Set(skipped);
    const prevRaw = new Map(skippedRawKeys);
    const next = new Set(skipped);
    const nextRaw = new Map(skippedRawKeys);
    const wasSkipped = next.has(normKey);
    const storedKey = skippedRawKeys.get(normKey) ?? normKey;
    if (wasSkipped) {
      next.delete(normKey);
      nextRaw.delete(normKey);
    } else {
      next.add(normKey);
      nextRaw.set(normKey, normKey);
    }
    setSkipped(next); // optimistic
    setSkippedRawKeys(nextRaw);
    try {
      if (wasSkipped) {
        await adminRemoveWeeklySkip({
          data: { accessToken, parshaKey: currentParshaKey, titleKey: storedKey, jewishYear },
        });
      } else {
        await adminAddWeeklySkip({
          data: { accessToken, parshaKey: currentParshaKey, titleKey: normKey, jewishYear },
        });
      }
    } catch {
      setSkipped(prev); // revert on failure
      setSkippedRawKeys(prevRaw);
    }
  };

  const checklistParshaComparableKey = resolvedCurrentParsha
    ? toParshaComparableKey(resolvedCurrentParsha)
    : currentParshaKey
      ? toParshaComparableKey(currentParshaKey)
      : currentParshaLabel
        ? toParshaComparableKey(currentParshaLabel)
        : null;

  // PDFs uploaded for the current parsha + Jewish year.
  const pdfsForCurrent = pdfs.filter(
    (p) =>
      checklistParshaComparableKey &&
      jewishYear != null &&
      p.jewish_year === jewishYear &&
      toParshaComparableKey(p.parsha_key) === checklistParshaComparableKey,
  );

  type ChecklistStatus = "uploaded" | "skipped" | "missing";
  const activeSources = sources.filter((s) => s.active);
  const checklist: Array<{ title: string; status: ChecklistStatus }> = activeSources.map(
    (source) => {
      const title = source.title;
      // Match by publication_id when both sides are linked; normalized title otherwise.
      if (pdfsForCurrent.some((p) => matchesSource(p, source))) {
        return { title, status: "uploaded" as const };
      }
      if (skipped.has(normalizeTitleKey(title))) return { title, status: "skipped" as const };
      return { title, status: "missing" as const };
    },
  );

  const uploadedCount = checklist.filter((c) => c.status === "uploaded").length;
  const countableTotal = checklist.filter((c) => c.status !== "skipped").length;

  // Unpublished (draft) PDFs for the CURRENT parsha + year — targets for "Publish All".
  const unpublishedForCurrent = pdfs.filter(
    (p) =>
      !p.published &&
      checklistParshaComparableKey &&
      jewishYear != null &&
      p.jewish_year === jewishYear &&
      toParshaComparableKey(p.parsha_key) === checklistParshaComparableKey,
  );

  const [publishingWeek, setPublishingWeek] = useState(false);
  type PublishResult = { id: string; title: string; status: "pending" | "ok" | "error"; error?: string };
  const [publishResults, setPublishResults] = useState<PublishResult[] | null>(null);
  const publishAllForWeek = async () => {
    if (!accessToken) return;
    if (unpublishedForCurrent.length === 0) {
      alert("No unpublished PDFs for this parsha.");
      return;
    }
    const targets = unpublishedForCurrent.map((p) => ({ id: p.id, title: p.title }));
    const titles = targets.map((p) => `• ${p.title}`).join("\n");
    const msg = `Publish ${targets.length} PDF${targets.length === 1 ? "" : "s"} for ${currentParshaLabel}?\n\n${titles}\n\nThis will make them live on the homepage.`;
    if (!confirm(msg)) return;
    setPublishingWeek(true);
    setPublishResults(targets.map((t) => ({ ...t, status: "pending" as const })));
    for (const t of targets) {
      try {
        await adminTogglePublished({ data: { accessToken, id: t.id, published: true } });
        setPublishResults((prev) =>
          (prev ?? []).map((r) => (r.id === t.id ? { ...r, status: "ok" as const } : r)),
        );
      } catch (e) {
        const message = e instanceof Error ? e.message : "unknown error";
        setPublishResults((prev) =>
          (prev ?? []).map((r) =>
            r.id === t.id ? { ...r, status: "error" as const, error: message } : r,
          ),
        );
      }
    }
    try {
      await refresh();
    } catch {
      /* ignore refresh errors; results already shown */
    }
    setPublishingWeek(false);
  };



  // Select a canonical publication by id: fills the title and the canonical defaults.
  const selectPublicationId = (id: string) => {
    setPublicationId(id);
    const pub = canonicalPubs.find((p) => p.id === id);
    if (!pub) return;
    // Individual titles are suggested from the uploaded filename for these slots.
    setTitle(usesFilenameSuggestedTitle(id) && file
      ? suggestedPdfUploadTitle(file.name, id, parshaKey)
      : usesIndividualPdfTitle(id) ? "" : pub.name);
    setUploadAudience(pub.default_audience ?? "");
    setUploadFormatType(pub.default_format_type ?? "");
    setUploadDescription((pub as { default_description?: string | null }).default_description ?? "");
    setShowUploadDetails(false);
  };

  useEffect(() => {
    (async () => {
      try {
        const r = await listCanonicalPublications();
        setCanonicalPubs((r?.publications ?? []) as CanonicalPub[]);
      } catch {
        setCanonicalPubs([]);
      }
    })();
  }, []);

  const useExpectedTitle = (title: string) => {
    setTitle(title);
    const original = requiredOriginalSeries(title);
    const linkedId = linkedIndividualChecklistPublicationId(title, sources, canonicalPubs);
    const match = canonicalPubs.find((p) => p.active && (original
      ? p.id === original.id
      : linkedId ? p.id === linkedId : p.name.trim().toLowerCase() === title.trim().toLowerCase()));
    if (match) {
      selectPublicationId(match.id);
      setTitleFreeText(false);
    } else {
      setPublicationId("");
      setTitleFreeText(true);
    }
    if (resolvedCurrentParsha) {
      setParshaKey(resolvedCurrentParsha);
      setParshaUserTouched(false);
    }
    document.getElementById("upload-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };


  useEffect(() => {
    (async () => {
      if (!accessToken) {
        setIsAdmin(null);
        return;
      }
      const r = await checkIsAdmin({ data: { accessToken } });
      setIsAdmin(r.isAdmin);
      // Verified admins are automatically excluded from reader analytics in this browser.
      if (r.isAdmin) {
        void fetch("/api/internal-device", {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accessToken, action: "mark" }),
        }).catch(() => undefined);
      }
    })();
  }, [accessToken]);

  // Subscribers load independently of every other dashboard request so an
  // unrelated failure can never leave the tab showing a false empty list.
  const loadSubscribers = async () => {
    if (!accessToken || !isAdmin) return;
    const reqId = ++subscribersReqId.current;
    setSubscribersStatus("loading");
    setSubscribersError(null);
    const r = await fetchSubscriberList(() => adminListSubscribers({ data: { accessToken } }));
    if (reqId !== subscribersReqId.current) return; // a newer request superseded this one
    if (r.ok) {
      setSubscribers(r.subscribers as Subscriber[]);
      setSubscribersStatus("ready");
    } else {
      setSubscribersError(r.error);
      setSubscribersStatus("error");
    }
  };

  const refresh = async () => {
    if (!accessToken || !isAdmin) return;
    await refreshAdminDashboard({ loadSubscribers, loadOthers: refreshOthers });
  };

  const refreshOthers = async () => {
    if (!accessToken || !isAdmin) return;
    const [p, o, cs, cm, ann, wn, wnp, tp] = await Promise.all([
      adminListPdfs({ data: { accessToken } }),
      getParshaOverride(),
      adminListChecklistSources({ data: { accessToken } }),
      adminListContactMessages({ data: { accessToken } }).then(
        (r) => ({ ok: true as const, messages: r.messages as ContactMessageRow[] }),
        (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "unknown" }),
      ),
      getAnnouncementBanner(),
      getWhatsNewBanner(),
      getWhatsNewPopup(),
      getThursdayProgress(),
    ]);
    setPdfs(p.pdfs as PdfRow[]);
    setOverride(editableParshaOverride(o));
    setStaleOverride(!o.isActive ? o.override : null);
    setExplicitOverride(false);
    setSources(cs.sources as ChecklistSource[]);
    setAnnEnabled(ann.enabled);
    setAnnText(ann.text ?? "");
    setAnnLinkUrl(ann.linkUrl ?? "");
    setAnnLinkLabel(ann.linkLabel ?? "");
    setProgressFillStep(tp.fillStep);
    setProgressEtaLocal(tp.eta ? isoToDatetimeLocal(tp.eta) : "");
    setWnEnabled(wn.enabled);
    setWnText(wn.text ?? "");
    setWnLinkUrl(wn.linkUrl ?? "");
    setWnLinkLabel(wn.linkLabel ?? "");
    setWnpEnabled(wnp.enabled);
    setWnpHeading(wnp.heading || "What's New");
    setWnpItems(
      wnp.items.length > 0
        ? wnp.items.map((i) => ({
            title: i.title,
            description: i.description ?? "",
            linkUrl: i.linkUrl ?? "",
            linkLabel: i.linkLabel ?? "",
          }))
        : [emptyItem()],
    );
    setWnpVersion(wnp.version);
    if (cm.ok) {
      setContactMessages(cm.messages);
      setContactMessagesError(null);
    } else {
      setContactMessages([]);
      setContactMessagesError("Could not load contact messages.");
    }
  };

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, isAdmin]);

  // Default form submit (Enter / primary button) publishes; the draft
  // button calls this with action="draft". Guarded against double-submit.
  const handleUpload = async (
    e: React.FormEvent | null,
    action: "publish" | "draft" = "publish",
  ) => {
    e?.preventDefault();
    if (!accessToken || !file || busy) return;
    const associationError = frankenhuisUploadTitleError(file.name, publicationId, parshaKey, title) ?? originalPublicationError(title, publicationId);
    if (associationError) {
      setMsg({ kind: "error", text: associationError });
      setUploadResult(null);
      return;
    }
    const willPublish = action === "publish";
    if (willPublish) {
      const qualityError = publicationQualityError({
        title, parsha_key: parshaKey, audience: uploadAudience,
        format_type: uploadFormatType, description: uploadDescription,
      }, false);
      if (qualityError) {
        setShowUploadDetails(true);
        setMsg({ kind: "error", text: qualityError });
        setUploadResult(null);
        return;
      }
    }
    const submittedTitle = title;
    const submittedParsha = parshaKey;
    setBusy(true);
    setUploadAction(action);
    setMsg(null);
    setUploadResult(null);
    try {
      const jewishYear = await getCurrentJewishYear();

      // UI-side duplicate guard: same parsha + jewish year + source/placement (title).
      const incomingTitleKey = normalizeTitleKey(title);
      const incomingParshaKey = toParshaComparableKey(parshaKey);
      const dup = pdfs.find(
        (p) =>
          p.jewish_year === jewishYear &&
          toParshaComparableKey(p.parsha_key) === incomingParshaKey &&
          normalizeTitleKey(p.title) === incomingTitleKey,
      );
      if (dup) {
        setMsg({
          kind: "error",
          text: "A file is already uploaded for this placement. Delete the existing one first if you want to replace it.",
        });
        setBusy(false);
        return;
      }

      const buf = await file.arrayBuffer();
      let bin = "";
      const bytes = new Uint8Array(buf);
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
      }
      const fileBase64 = btoa(bin);
      const uploaded = await adminUploadPdf({
        data: {
          accessToken,
          parshaKey,
          title,
          subtitle: null,
          published: willPublish,
          fileName: file.name,
          fileBase64,
          jewishYear,
          publicationId: publicationId || null,
          primaryCategory: null,
          publication: (uploadPublication || null) as any,
          tags: null,
          description: uploadDescription.trim() ? uploadDescription.trim() : null,
          audience: (uploadAudience || null) as any,
          featuredSlot: null,
          formatType: (uploadFormatType || null) as any,
          // page_count is derived from the PDF server-side.
          pageCount: null,
          badge: null,
        },
      });
      // Best-effort first-page preview; a failure must not fail the upload.
      if (uploaded?.id) {
        try {
          const { renderFirstPageThumbBase64, renderSmallThumbBase64, renderMediumThumbBase64 } =
            await import("@/lib/pdf-thumb");
          const pngBase64 = await renderFirstPageThumbBase64(file);
          if (pngBase64) {
            const smallWebpBase64 = await renderSmallThumbBase64(pngBase64);
            const mediumWebpBase64 = await renderMediumThumbBase64(pngBase64);
            await adminUploadPdfThumb({
              data: { accessToken, id: uploaded.id, pngBase64, smallWebpBase64, mediumWebpBase64 },
            });
          }
        } catch (e) {
          console.error("thumbnail generation failed", e);
        }
        // Keep original PDF bytes intact. Compression is an explicit,
        // review-only action, never an automatic post-upload replacement.
      }
      setTitle("");
      setPublicationId("");
      setTitleFreeText(false);
      setSubtitle("");
      setFile(null);
      setUploadPublication("");
      setUploadPublicationTouched(false);
      setUploadDescription("");
      setUploadAudience("");
      setUploadFeaturedSlot("");
      setUploadFormatType("");
      setUploadPageCount("");
      setUploadBadge("");
      setShowUploadDetails(false);
      (document.getElementById("pdf-file-input") as HTMLInputElement | null)?.value &&
        ((document.getElementById("pdf-file-input") as HTMLInputElement).value = "");
      // Confirm from the server-returned status, never assume it.
      setUploadResult({
        id: uploaded.id,
        title: submittedTitle,
        parsha: submittedParsha,
        jewishYear,
        published: uploaded?.published === true,
      });
      await refresh();
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Unknown error";
      const unreadable =
        err instanceof DOMException ||
        /could not be read|NotReadable|permission problems/i.test(detail);
      setMsg({
        kind: "error",
        text: unreadable ? FILE_READ_HINT : `Upload failed: ${detail}`,
      });
    } finally {
      setBusy(false);
      setUploadAction(null);
    }
  };

  const handleSaveDraft = () => {
    void handleUpload(null, "draft");
  };

  const handleToggle = async (id: string, next: boolean) => {
    if (!accessToken) return;
    await adminTogglePublished({ data: { accessToken, id, published: next } });
    await refresh();
  };

  const handleDelete = async (id: string) => {
    if (!accessToken) return;
    if (!confirm("Delete this PDF? This cannot be undone.")) return;
    await adminDeletePdf({ data: { accessToken, id } });
    await refresh();
  };

  const startEditPdf = (id: string) => {
    setEditingPdfId(id);
    setReplaceFile(null);
    const row = pdfs.find((p) => p.id === id);
    setEditMetaTitle(row?.title ?? "");
    setEditMetaSubtitle(row?.subtitle ?? "");
    setEditMetaPublication((row?.publication as string) ?? "");
    setEditMetaDescription((row?.description as string) ?? "");
    setEditMetaAudience((row?.audience as string) ?? "");
    setEditMetaFeaturedSlot((row?.featured_slot as string) ?? "");
    setEditMetaFormatType((row?.format_type as string) ?? "");
    setEditMetaContentType((row?.content_type as string) ?? "");
    setEditMetaPageCount(row?.page_count != null ? String(row.page_count) : "");
    setEditMetaBadge((row?.badge as string) ?? "");
  };

  const cancelEditPdf = () => {
    setEditingPdfId(null);
    setReplaceFile(null);
  };

  const onReplaceFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] ?? null;
    if (!picked) {
      setReplaceFile(null);
      return;
    }
    try {
      setReplaceFile(await snapshotPickedFile(picked));
    } catch {
      setReplaceFile(null);
      setMsg({ kind: "error", text: FILE_READ_HINT });
    }
  };

  const handleSaveMeta = async (id: string) => {
    if (!accessToken) return;
    setSavingMeta(true);
    setMsg(null);
    try {
      await adminUpdatePdfMeta({
        data: {
          accessToken,
          id,
          title: editMetaTitle,
          subtitle: editMetaSubtitle || null,
          primaryCategory: null,
          publication: (editMetaPublication || null) as any,
          tags: null,
          description: editMetaDescription.trim() ? editMetaDescription.trim() : null,
          audience: (editMetaAudience || null) as any,
          featuredSlot: (editMetaFeaturedSlot || null) as any,
          formatType: (editMetaFormatType || null) as any,
          contentType: (editMetaContentType || null) as any,
          pageCount: editMetaPageCount.trim() ? Number(editMetaPageCount) : null,
          badge: (editMetaBadge || null) as any,
        },
      });
      setMsg({ kind: "success", text: "Metadata saved." });
      await refresh();
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Unknown error";
      setMsg({ kind: "error", text: `Save failed: ${detail}` });
    } finally {
      setSavingMeta(false);
    }
  };

  const handleReplacePdf = async (id: string) => {
    if (!accessToken || !replaceFile) return;
    setReplacing(true);
    setMsg(null);
    try {
      const buf = await replaceFile.arrayBuffer();
      let bin = "";
      const bytes = new Uint8Array(buf);
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
      }
      const fileBase64 = btoa(bin);
      await adminReplacePdfFile({
        data: { accessToken, id, fileName: replaceFile.name, fileBase64 },
      });
      // Keep the replacement exactly as supplied; no automatic lossy rewrite.
      // Regenerate the preview so the card never shows the previous sheet.
      try {
        const { renderFirstPageThumbBase64, renderSmallThumbBase64, renderMediumThumbBase64 } =
          await import("@/lib/pdf-thumb");
        const pngBase64 = await renderFirstPageThumbBase64(replaceFile);
        if (pngBase64) {
          const smallWebpBase64 = await renderSmallThumbBase64(pngBase64);
          const mediumWebpBase64 = await renderMediumThumbBase64(pngBase64);
          await adminUploadPdfThumb({
            data: { accessToken, id, pngBase64, smallWebpBase64, mediumWebpBase64 },
          });
        }
      } catch (e) {
        console.error("thumbnail regeneration failed", e);
      }
      setMsg({ kind: "success", text: "PDF replaced." });
      cancelEditPdf();
      await refresh();
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Unknown error";
      setMsg({ kind: "error", text: `Replace failed: ${detail}` });
    } finally {
      setReplacing(false);
    }
  };

  const handleAddSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !newSourceTitle.trim()) return;
    const nextOrder = sources.length
      ? Math.max(...sources.map((s) => s.sort_order)) + 10
      : 10;
    setBusy(true);
    try {
      await adminAddChecklistSource({
        data: { accessToken, title: newSourceTitle.trim(), sortOrder: nextOrder },
      });
      setNewSourceTitle("");
      await refresh();
    } catch (err) {
      setMsg({ kind: "error", text: err instanceof Error ? err.message : "Could not add source" });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSourceActive = async (id: string, active: boolean) => {
    if (!accessToken) return;
    await adminUpdateChecklistSource({ data: { accessToken, id, active } });
    await refresh();
  };

  const handleSourceSortChange = async (id: string, sortOrder: number) => {
    if (!accessToken) return;
    await adminUpdateChecklistSource({ data: { accessToken, id, sortOrder } });
    await refresh();
  };

  const handleSourceTitleChange = async (id: string, title: string) => {
    if (!accessToken) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setMsg({ kind: "error", text: "Title cannot be empty." });
      await refresh();
      return;
    }
    try {
      await adminUpdateChecklistSource({ data: { accessToken, id, title: trimmed } });
      await refresh();
    } catch (err) {
      setMsg({
        kind: "error",
        text: `Rename failed: ${err instanceof Error ? err.message : "unknown error"}`,
      });
    }
  };

  const handleDeleteSource = async (id: string, title: string) => {
    if (!accessToken) return;
    if (!confirm(`Delete checklist source "${title}"? Use Inactive instead to keep history.`)) return;
    await adminDeleteChecklistSource({ data: { accessToken, id } });
    await refresh();
  };

  const handleDeleteContactMessage = async (id: string) => {
    if (!accessToken) return;
    if (!confirm("Delete this contact message?")) return;
    try {
      await adminDeleteContactMessage({ data: { accessToken, id } });
      await refresh();
    } catch (err) {
      setMsg({
        kind: "error",
        text: `Could not delete message: ${err instanceof Error ? err.message : "unknown error"}`,
      });
    }
  };

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setBusy(true);
    setMsg(null);
    try {
      await adminSetAnnouncementBanner({
        data: {
          accessToken,
          enabled: annEnabled,
          text: annText.trim() ? annText.trim() : null,
          linkUrl: annLinkUrl.trim() ? annLinkUrl.trim() : null,
          linkLabel: annLinkLabel.trim() ? annLinkLabel.trim() : null,
        },
      });
      setMsg({ kind: "success", text: "Announcement banner saved." });
    } catch (err) {
      setMsg({
        kind: "error",
        text: `Save failed: ${err instanceof Error ? err.message : "unknown error"}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveThursdayProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setBusy(true);
    setMsg(null);
    try {
      await adminSetThursdayProgress({
        data: {
          accessToken,
          fillStep: progressFillStep,
          eta: progressEtaLocal ? new Date(progressEtaLocal).toISOString() : null,
        },
      });
      setMsg({ kind: "success", text: "Thursday progress saved." });
    } catch (err) {
      setMsg({
        kind: "error",
        text: `Save failed: ${err instanceof Error ? err.message : "unknown error"}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveWhatsNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setBusy(true);
    setMsg(null);
    try {
      await adminSetWhatsNewBanner({
        data: {
          accessToken,
          enabled: wnEnabled,
          text: wnText.trim() ? wnText.trim() : null,
          linkUrl: wnLinkUrl.trim() ? wnLinkUrl.trim() : null,
          linkLabel: wnLinkLabel.trim() ? wnLinkLabel.trim() : null,
        },
      });
      setMsg({ kind: "success", text: "What's New banner saved." });
    } catch (err) {
      setMsg({
        kind: "error",
        text: `Save failed: ${err instanceof Error ? err.message : "unknown error"}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const updateWnpItem = (idx: number, patch: Partial<WnpItem>) => {
    setWnpItems((items) => items.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };
  const addWnpItem = () => {
    setWnpItems((items) => (items.length >= 4 ? items : [...items, emptyItem()]));
  };
  const removeWnpItem = (idx: number) => {
    setWnpItems((items) => (items.length <= 1 ? items : items.filter((_, i) => i !== idx)));
  };

  const handleSaveWhatsNewPopup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setBusy(true);
    setMsg(null);
    try {
      const cleanedItems = wnpItems
        .map((i) => ({
          title: i.title.trim(),
          description: i.description.trim() || null,
          linkUrl: i.linkUrl.trim() || null,
          linkLabel: i.linkLabel.trim() || null,
        }))
        .filter((i) => i.title.length > 0);
      if (cleanedItems.length === 0 && wnpEnabled) {
        setMsg({ kind: "error", text: "Add at least one item with a title, or disable the popup." });
        setBusy(false);
        return;
      }
      const res = await adminSetWhatsNewPopup({
        data: {
          accessToken,
          enabled: wnpEnabled,
          heading: wnpHeading.trim() || "What's New",
          items: cleanedItems,
        },
      });
      setWnpVersion(res.version);
      setMsg({ kind: "success", text: `What's New popup saved (version ${res.version}).` });
    } catch (err) {
      setMsg({
        kind: "error",
        text: `Save failed: ${err instanceof Error ? err.message : "unknown error"}`,
      });
    } finally {
      setBusy(false);
    }
  };


  const handleOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setBusy(true);
    try {
      await adminSetParshaOverride({
        data: {
          accessToken,
          override: override.trim() || null,
          confirmedReadingDate: explicitOverride ? liveReadingDate : null,
        },
      });
      setStaleOverride(null);
      setExplicitOverride(false);
      setMsg({ kind: "success", text: "Override saved." });
    } catch (error) {
      setMsg({ kind: "error", text: error instanceof Error ? error.message : "Override save failed." });
    } finally {
      setBusy(false);
    }
  };

  // While auth is hydrating, or while we're still resolving an OAuth
  // callback in the URL, show a loader instead of flashing the sign-in screen.
  const hasAuthCallbackInUrl =
    typeof window !== "undefined" &&
    (window.location.hash.includes("access_token=") ||
      window.location.search.includes("code="));

  if (loading || hasAuthCallbackInUrl) {
    return <div className="min-h-screen flex items-center justify-center text-muted-foreground">Loading…</div>;
  }

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4">
        <div className="parchment-frame max-w-md w-full">
          <div className="parchment-panel text-center">
            <h1 className="font-serif text-3xl font-bold text-primary">Admin Sign-in</h1>
            <p className="mt-3 text-muted-foreground">Sign in with Google to manage Torah PDFs.</p>
            <button
              onClick={signInWithGoogle}
              className="mt-6 inline-flex items-center justify-center rounded-full bg-primary px-6 py-3 font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Sign in with Google
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isAdmin === false) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4 text-center">
        <div className="max-w-md">
          <h1 className="font-serif text-2xl font-bold text-primary">Not authorized</h1>
          <p className="mt-3 text-muted-foreground">
            Your account ({session.user.email}) is not an admin.
          </p>
          <button onClick={signOut} className="mt-6 underline text-primary">
            Sign out
          </button>
        </div>
      </div>
    );
  }

  // Session exists but admin status is still being verified — keep the
  // loader up rather than briefly showing the dashboard to a non-admin.
  if (isAdmin === null) {
    return <div className="min-h-screen flex items-center justify-center text-muted-foreground">Verifying access…</div>;
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-6xl px-4 py-8 space-y-8">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="font-serif text-3xl md:text-4xl font-bold text-primary">Admin Dashboard</h1>
            <p className="mt-1 text-sm text-muted-foreground">Manage weekly publications, the PDF library, subscribers, and site operations.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground sm:justify-end sm:text-sm">
            <span className="break-all">{session.user.email}</span>
            <button onClick={signOut} className="underline text-primary">
              Sign out
            </button>
          </div>
        </header>

        {msg && (
          <div
            className={
              msg.kind === "error"
                ? "rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-2 text-sm text-destructive"
                : "rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-sm text-foreground"
            }
            role={msg.kind === "error" ? "alert" : "status"}
          >
            {msg.text}
          </div>
        )}

        <AdminMiniDashboard
          accessToken={accessToken}
          checklist={{
            uploadedCount,
            countableTotal,
            missingTitles: checklist.filter((c) => c.status === "missing").map((c) => c.title),
            parshaLabel: currentParshaLabel,
          }}
        />

        <div className="flex justify-end">
          <Link
            to="/admin-analytics"
            className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Open Site Analytics →
          </Link>
        </div>

        <section className="parchment-frame">
          <div className="parchment-panel">
            <MaintenanceModeControl accessToken={accessToken} />
          </div>
        </section>

        <Tabs defaultValue="this-week" className="w-full">
          <TabsList aria-label="Admin sections" className="grid h-auto w-full grid-cols-2 gap-1 rounded-md bg-muted/60 p-2 sm:flex sm:flex-wrap sm:justify-start">
            <TabsTrigger value="this-week">This Week</TabsTrigger>
            <TabsTrigger value="pdf-library">PDF Library</TabsTrigger>
            <TabsTrigger value="audio-books">Audio Books</TabsTrigger>
            <TabsTrigger value="site-content">Banners</TabsTrigger>
            <TabsTrigger value="editorial-gems">Hidden Gems</TabsTrigger>
            <TabsTrigger value="subscribers-analytics">Subscribers</TabsTrigger>
            <TabsTrigger value="visitor-activity">Visitors</TabsTrigger>
            <TabsTrigger value="security">Security</TabsTrigger>
            <TabsTrigger value="notifications">Alerts</TabsTrigger>
            <TabsTrigger value="settings">Settings</TabsTrigger>
          </TabsList>
          <TabsContent value="editorial-gems" className="mt-8">{accessToken && <HiddenGemsEditor accessToken={accessToken} />}</TabsContent>
          <TabsContent value="this-week" className="space-y-8 mt-8">
        <section className="parchment-frame">
          <div className="parchment-panel">
            <ThursdayProgressForm
              fillStep={progressFillStep}
              onFillStepChange={setProgressFillStep}
              etaLocal={progressEtaLocal}
              onEtaLocalChange={setProgressEtaLocal}
              onSubmit={handleSaveThursdayProgress}
              busy={busy}
            />
          </div>
        </section>
        <section className="parchment-frame">
          <div className="parchment-panel">
            <WeeklyChecklistSection
              currentParshaLabel={currentParshaLabel}
              currentParshaKey={currentParshaKey}
              uploadedCount={uploadedCount}
              countableTotal={countableTotal}
              checklist={checklist}
              publishingWeek={publishingWeek}
              unpublishedCount={unpublishedForCurrent.length}
              onPublishAllForWeek={publishAllForWeek}
              publishResults={publishResults}
              onDismissPublishResults={() => setPublishResults(null)}
              onUseExpectedTitle={useExpectedTitle}
              onToggleSkip={toggleSkip}
            />
          </div>
        </section>
        <section id="upload-section" className="parchment-frame">
          <div className="parchment-panel">
            <h2 className="font-serif text-2xl font-semibold text-primary">Upload PDF</h2>
            <UploadPdfForm
              onSubmit={handleUpload}
              uploadParshaReady={uploadParshaReady}
              parshaKey={parshaKey}
              onParshaChange={(value) => {
                setParshaKey(value);
                setParshaUserTouched(true);
                if (file && isFrankenhuisUploadSlot(publicationId) &&
                    title === suggestedPdfUploadTitle(file.name, publicationId, parshaKey)) {
                  setTitle(suggestedPdfUploadTitle(file.name, publicationId, value));
                }
              }}
              canonicalPubs={canonicalPubs}
              titleFreeText={titleFreeText}
              publicationId={publicationId}
              onPublicationSelectValue={(value) => {
                if (value === "__other__") {
                  setPublicationId("");
                  setTitle("");
                  setTitleFreeText(true);
                  return;
                }
                selectPublicationId(value);
              }}
              onChooseFromPublications={() => {
                setTitleFreeText(false);
                setTitle("");
              }}
              title={title}
              onTitleChange={setTitle}
              uploadAudience={uploadAudience}
              onUploadAudienceChange={setUploadAudience}
              uploadFormatType={uploadFormatType}
              onUploadFormatTypeChange={setUploadFormatType}
              showUploadDetails={showUploadDetails}
              onToggleDetails={() => setShowUploadDetails((v) => !v)}
              uploadDescription={uploadDescription}
              onUploadDescriptionChange={setUploadDescription}
              selectedFileBytes={file?.size ?? null}
              onFileInputChange={async (picked) => {
                if (!picked) {
                  setFile(null);
                  return;
                }
                if (!title.trim() || usesFilenameSuggestedTitle(publicationId)) {
                  setTitle(suggestedPdfUploadTitle(picked.name, publicationId, parshaKey));
                }
                try {
                  setFile(await snapshotPickedFile(picked));
                  setMsg(null);
                } catch {
                  setFile(null);
                  setMsg({ kind: "error", text: FILE_READ_HINT });
                }
              }}
              onSaveDraft={handleSaveDraft}
              busyAction={uploadAction}
              uploadResult={uploadResult}
              msg={msg}
            />

            <div className="mt-6 border-t border-accent/30 pt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={publishAllForWeek}
                disabled={publishingWeek || unpublishedForCurrent.length === 0}
                className="rounded-full bg-primary px-6 py-2 text-sm font-semibold text-primary-foreground hover:bg-accent hover:text-accent-foreground transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                title={
                  unpublishedForCurrent.length === 0
                    ? "No draft PDFs for this parsha"
                    : `Publish ${unpublishedForCurrent.length} draft PDF${unpublishedForCurrent.length === 1 ? "" : "s"} for this week`
                }
              >
                {publishingWeek
                  ? "Publishing…"
                  : `Publish All for This Week${unpublishedForCurrent.length > 0 ? ` (${unpublishedForCurrent.length})` : ""}`}
              </button>
              <span className="text-sm text-muted-foreground">
                {unpublishedForCurrent.length === 0
                  ? `No unpublished PDFs for ${currentParshaLabel}.`
                  : `${unpublishedForCurrent.length} draft PDF${unpublishedForCurrent.length === 1 ? "" : "s"} for ${currentParshaLabel} waiting to go live.`}
              </span>
            </div>
          </div>
        </section>
          </TabsContent>
          <TabsContent value="audio-books" className="space-y-6 mt-8">
            {accessToken && <ParshaAudioBookAdmin accessToken={accessToken} />}
          </TabsContent>
          <TabsContent value="pdf-library" className="space-y-6 mt-8">
            <div>
              <h2 className="font-serif text-2xl font-semibold text-primary">PDF Library</h2>
              <p className="mt-1 text-sm text-muted-foreground">Search and manage all publications here. Weekly uploads and the release checklist remain under This Week.</p>
            </div>
            {accessToken && <OriginalCoverManager accessToken={accessToken} pdfs={pdfs} />}
        <section className="parchment-frame">
          <div className="parchment-panel">
            <PdfListSection
              pdfs={pdfs}
              showAllPdfs={showAllPdfs}
              onToggleShowAllPdfs={() => setShowAllPdfs((v) => !v)}
              yearFilter={yearFilter}
              onYearFilterChange={setYearFilter}
              checklistParshaComparableKey={checklistParshaComparableKey}
              jewishYear={jewishYear}
              toParshaComparableKey={toParshaComparableKey}
              descBulk={descBulk}
              onGenerateAllDescriptions={handleGenerateAllDescriptions}
              editingPdfId={editingPdfId}
              onStartEditPdf={startEditPdf}
              onCancelEditPdf={cancelEditPdf}
              onToggle={handleToggle}
              generatingSummaryId={generatingSummaryId}
              onGenerateSummary={handleGenerateSummary}
              onDelete={handleDelete}
              replaceFile={replaceFile}
              onReplaceFileInputChange={onReplaceFileInputChange}
              replacing={replacing}
              onReplacePdf={handleReplacePdf}
              recompressingId={recompressingId}
              recompressResult={recompressResult}
              onRecompressPdf={handleRecompressPdf}
              editMetaTitle={editMetaTitle}
              onEditMetaTitleChange={setEditMetaTitle}
              editMetaSubtitle={editMetaSubtitle}
              onEditMetaSubtitleChange={setEditMetaSubtitle}
              editMetaDescription={editMetaDescription}
              onEditMetaDescriptionChange={setEditMetaDescription}
              editMetaAudience={editMetaAudience}
              onEditMetaAudienceChange={setEditMetaAudience}
              editMetaFeaturedSlot={editMetaFeaturedSlot}
              onEditMetaFeaturedSlotChange={setEditMetaFeaturedSlot}
              editMetaContentType={editMetaContentType}
              onEditMetaContentTypeChange={setEditMetaContentType}
              editMetaFormatType={editMetaFormatType}
              onEditMetaFormatTypeChange={setEditMetaFormatType}
              editMetaPageCount={editMetaPageCount}
              onEditMetaPageCountChange={setEditMetaPageCount}
              editMetaBadge={editMetaBadge}
              onEditMetaBadgeChange={setEditMetaBadge}
              savingMeta={savingMeta}
              onSaveMeta={handleSaveMeta}
            />
          </div>
        </section>
          </TabsContent>
          <TabsContent value="site-content" className="space-y-8 mt-8">
        <section className="parchment-frame">
          <div className="parchment-panel">
            <SimpleBannerForm
              title="Announcement Banner"
              description="A slim banner at the top of the homepage. When disabled, nothing renders."
              onSubmit={handleSaveAnnouncement}
              enabled={annEnabled}
              onEnabledChange={setAnnEnabled}
              enableLabel="Enable banner"
              text={annText}
              onTextChange={setAnnText}
              textLabel="Banner Text"
              textPlaceholder="e.g., Wishing all our readers a Gut Shabbos."
              linkUrl={annLinkUrl}
              onLinkUrlChange={setAnnLinkUrl}
              linkLabel={annLinkLabel}
              onLinkLabelChange={setAnnLinkLabel}
              linkLabelPlaceholder="Read more"
              linkHint="Link only appears on the homepage when both URL and Label are filled in."
              busy={busy}
              saveButtonLabel="Save banner"
            />
          </div>
        </section>
        <section className="parchment-frame">
          <div className="parchment-panel">
            <SimpleBannerForm
              title="What’s New Banner"
              description="A compact pill badge that sits above the announcement bar on the homepage. Independent of the Announcement Banner."
              onSubmit={handleSaveWhatsNew}
              enabled={wnEnabled}
              onEnabledChange={setWnEnabled}
              enableLabel="Enable What’s New badge"
              text={wnText}
              onTextChange={setWnText}
              textLabel="Badge Text"
              textPlaceholder="e.g., New publication added: Peninei Mechkerei Eretz"
              linkUrl={wnLinkUrl}
              onLinkUrlChange={setWnLinkUrl}
              linkLabel={wnLinkLabel}
              onLinkLabelChange={setWnLinkLabel}
              linkLabelPlaceholder="See it"
              linkHint="Link only appears when both URL and Label are filled in."
              busy={busy}
              saveButtonLabel="Save What’s New"
            />
          </div>
        </section>
        <section className="parchment-frame">
          <div className="parchment-panel">
            <WhatsNewPopupForm
              wnpVersion={wnpVersion}
              onSubmit={handleSaveWhatsNewPopup}
              wnpEnabled={wnpEnabled}
              onWnpEnabledChange={setWnpEnabled}
              wnpHeading={wnpHeading}
              onWnpHeadingChange={setWnpHeading}
              wnpItems={wnpItems}
              onUpdateItem={updateWnpItem}
              onAddItem={addWnpItem}
              onRemoveItem={removeWnpItem}
              busy={busy}
            />
          </div>
        </section>
          </TabsContent>
          <TabsContent value="settings" className="space-y-8 mt-8">
        <section className="parchment-frame">
          <div className="parchment-panel">
            <ParshaOverrideForm
              onSubmit={handleOverride}
              override={override}
              onOverrideChange={(value) => { setOverride(value); setExplicitOverride(false); }}
              staleOverride={staleOverride}
              explicitOverride={explicitOverride}
              currentReadingLabel={liveParshaLabel}
              currentReadingDate={liveReadingDate}
              onExplicitOverrideChange={setExplicitOverride}
              busy={busy}
            />
          </div>
        </section>
        <section className="parchment-frame">
          <div className="parchment-panel">
            <ManageChecklistSourcesSection
              sources={sources}
              newSourceTitle={newSourceTitle}
              onNewSourceTitleChange={setNewSourceTitle}
              onAddSource={handleAddSource}
              busy={busy}
              onSourceSortChange={handleSourceSortChange}
              onSourceTitleChange={handleSourceTitleChange}
              onToggleSourceActive={handleToggleSourceActive}
              onDeleteSource={handleDeleteSource}
            />
          </div>
        </section>
          </TabsContent>
          <TabsContent value="subscribers-analytics" className="space-y-8 mt-8">
        <section className="parchment-frame">
          <div className="parchment-panel">
            <SubscribersManager
              accessToken={accessToken}
              subscribers={subscribers}
              status={subscribersStatus}
              loadError={subscribersError}
              onRefresh={loadSubscribers}
              onChanged={loadSubscribers}
            />
          </div>
        </section>
        {accessToken && <VisitorFeedbackPanel accessToken={accessToken} />}
        <section className="parchment-frame">
          <div className="parchment-panel">
            <h2 className="font-serif text-2xl font-semibold text-primary">
              Contact Messages ({contactMessages.length})
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Messages submitted from the public Contact page.
            </p>
            {contactMessagesError ? (
              <p className="mt-4 text-sm text-destructive">{contactMessagesError}</p>
            ) : contactMessages.length === 0 ? (
              <p className="mt-4 text-muted-foreground">No contact messages yet.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {contactMessages.map((m) => (
                  <li
                    key={m.id}
                    className="rounded-md border border-border/60 bg-background/40 p-4"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <div className="space-x-2">
                        <span className="font-medium text-foreground">
                          {m.name && m.name.trim().length > 0 ? m.name : "—"}
                        </span>
                        <a
                          href={`mailto:${m.email}`}
                          className="text-primary underline underline-offset-2"
                        >
                          {m.email}
                        </a>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {new Date(m.created_at).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm text-foreground/90">
                      {m.message}
                    </p>
                    <div className="mt-3 text-right">
                      <button
                        onClick={() => handleDeleteContactMessage(m.id)}
                        className="text-destructive underline text-xs"
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
          </TabsContent>
          <TabsContent value="visitor-activity" className="space-y-8 mt-8">
            <VisitorActivitySection accessToken={accessToken} />
            <VideoEngagementSection accessToken={accessToken} />
          </TabsContent>
          <TabsContent value="security" className="space-y-8 mt-8">
            <BlockedVisitsSection accessToken={accessToken} />
            <VpnTrackingSection accessToken={accessToken} />
          </TabsContent>
          <TabsContent value="notifications" className="space-y-8 mt-8">
            <NotificationsSection accessToken={accessToken} />
          </TabsContent>
        </Tabs>
      </div>
      {summaryModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSummaryModal(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-background p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold">{summaryModal.title}</h3>
            {summaryModal.kind === "success" ? (
              <>
                <div className="mt-2 text-sm text-muted-foreground">
                  Content Type: <span className="font-medium text-foreground">{summaryModal.contentType ?? "—"}</span>
                </div>
                <div className="mt-4 whitespace-pre-wrap text-sm leading-relaxed">
                  {summaryModal.summary}
                </div>
              </>
            ) : (
              <div className="mt-4 rounded-md border border-destructive/60 bg-destructive/10 p-3 text-sm text-destructive whitespace-pre-wrap">
                {summaryModal.error}
              </div>
            )}
            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setSummaryModal(null)}
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

