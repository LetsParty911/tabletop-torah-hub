import React, { useState } from "react";
import { adminDeleteSubscribers } from "@/integrations/supabase/api.functions";
import { acquisitionSummary, type AcquisitionRange, type SubscriberRow, type SubscribersLoadStatus } from "@/lib/admin-subscribers-load";

export type Subscriber = SubscriberRow;

function acquisitionLabel(row: Subscriber): string {
  return row.acquisition === undefined ? "Unavailable" : row.acquisition?.conversion_channel ?? "Unknown";
}

function formatElapsed(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  if (seconds < 60) return seconds + "s";
  if (seconds < 3600) return Math.floor(seconds / 60) + "m";
  if (seconds < 86400) return Math.floor(seconds / 3600) + "h";
  return Math.floor(seconds / 86400) + "d";
}

type SubscribersManagerProps = {
  accessToken: string | null;
  subscribers: Subscriber[];
  onChanged: () => Promise<void> | void;
  /** Load state of the subscriber list; defaults to "ready" for legacy callers. */
  status?: SubscribersLoadStatus;
  loadError?: string | null;
  /** Re-requests the latest subscribers from the server. */
  onRefresh?: () => Promise<void> | void;
};

function formatSignupDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "America/New_York",
    });
  } catch {
    return iso;
  }
}

export default function SubscribersManager({
  accessToken,
  subscribers,
  onChanged,
  status = "ready",
  loadError = null,
  onRefresh,
}: SubscribersManagerProps) {
  const loading = status === "idle" || status === "loading";
  const failed = status === "error";
  const [query, setQuery] = useState("");
  const [range, setRange] = useState<AcquisitionRange>("week");
  const summary = acquisitionSummary(subscribers, range);
  const acquisitionUnavailable = subscribers.some((s) => s.acquisition === undefined);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return subscribers;
    return subscribers.filter((s) => [s.email, acquisitionLabel(s), s.acquisition?.first_channel, s.acquisition?.conversion_utm_campaign, s.acquisition?.publication_title].some((v) => v?.toLowerCase().includes(q)));
  }, [subscribers, query]);

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((s) => selected.has(s.id));

  const toggleAllVisible = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const s of filtered) next.delete(s.id);
      } else {
        for (const s of filtered) next.add(s.id);
      }
      return next;
    });
  };

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const runDelete = async (ids: string[], emails: string[]) => {
    if (ids.length === 0) return;
    if (!accessToken) return;
    const preview = emails.slice(0, 10).join("\n");
    const more = emails.length > 10 ? `\n…and ${emails.length - 10} more` : "";
    const msg =
      ids.length === 1
        ? `Delete this subscriber?\n\n${preview}\n\nThis cannot be undone.`
        : `Delete ${ids.length} subscribers?\n\n${preview}${more}\n\nThis cannot be undone.`;
    if (!confirm(msg)) return;
    setBusy(true);
    setError(null);
    try {
      await adminDeleteSubscribers({ data: { accessToken, ids } });
      setSelected((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const deleteSelected = () => {
    const ids = Array.from(selected);
    const emailById = new Map(subscribers.map((s) => [s.id, s.email]));
    const emails = ids.map((id) => emailById.get(id) ?? id);
    runDelete(ids, emails);
  };

  const deleteOne = (row: Subscriber) => runDelete([row.id], [row.email]);

  const downloadCsv = () => {
    const escape = (value: string) => {
      // Prevent spreadsheet formula execution in user-controlled fields.
      const v = /^[\s]*[=+\-@]|^[\t\r\n]/.test(value) ? "'" + value : value;
      return '"' + v.replace(/"/g, '""') + '"';
    };
    const header = "email,signup_date_et,form_source,first_channel,signup_channel,campaign,browser_status,sender_already_subscribed,seconds_from_first_visit,publication,attribution_method\n";
    const body = subscribers
      .map((s) => [
        s.email, formatSignupDate(s.created_at), s.source ?? "", s.acquisition?.first_channel ?? "",
        acquisitionLabel(s), s.acquisition?.conversion_utm_campaign ?? "", s.acquisition?.visitor_status ?? "",
        s.acquisition?.sender_already_subscribed == null ? "" : String(s.acquisition.sender_already_subscribed),
        s.acquisition?.seconds_from_first_visit == null ? "" : String(s.acquisition.seconds_from_first_visit),
        s.acquisition?.publication_title ?? s.acquisition?.signup_publication_path ?? s.acquisition?.last_publication_id ?? "",
        s.acquisition?.attribution_method ?? "",
      ].map(escape).join(","))
      .join("\n");
    const csv = header + body + (body ? "\n" : "");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-serif text-2xl font-semibold text-primary">
          Subscribers ({loading && subscribers.length === 0 ? "…" : subscribers.length})
        </h2>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span>
            {selected.size > 0 ? `${selected.size} selected` : `Showing ${filtered.length} of ${subscribers.length}`}
          </span>
          {onRefresh && (
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={loading}
              className="rounded border border-input px-2 py-1 text-xs text-foreground disabled:opacity-50"
            >
              {loading ? "Loading…" : "Refresh"}
            </button>
          )}
        </div>
      </div>

      {failed && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded border border-destructive/50 px-3 py-2 text-sm text-destructive">
          <span>
            Could not load subscribers{loadError ? `: ${loadError}` : "."}
            {subscribers.length > 0 ? " Showing the last list that loaded." : ""}
          </span>
          {onRefresh && (
            <button
              type="button"
              onClick={() => void onRefresh()}
              className="rounded border border-destructive px-2 py-0.5 text-xs"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {(!loading && !failed) && (
        <section className="mt-4 rounded border border-border p-3" aria-label="Subscriber acquisition">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-serif font-semibold text-primary">Subscriber acquisition</h3>
            <select aria-label="Acquisition period" value={range}
              onChange={(e) => setRange(e.target.value as AcquisitionRange)}
              className="rounded border border-input bg-background px-2 py-1 text-sm">
              <option value="week">This week (Sun–Sat, ET)</option>
              <option value="30days">Last 30 calendar days (ET)</option>
              <option value="all">All time</option>
            </select>
          </div>
          {acquisitionUnavailable && <p className="mt-2 text-sm text-muted-foreground">Acquisition data is unavailable for some rows. Their sources have not been assumed.</p>}
          <p className="mt-2 text-sm text-muted-foreground">{summary.total} local subscriber records created in this period. Sender-reported new and existing are separate; historical matches are inferred.</p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground">
                <th scope="col" className="p-2">Signup source</th>
                <th scope="col" className="p-2">Local records</th>
                <th scope="col" className="p-2">Sender-reported new</th>
                <th scope="col" className="p-2">Already in Sender</th>
                <th scope="col" className="p-2">Sender status unknown</th>
              </tr></thead>
              <tbody>{summary.channels.map(([channel, c]) => (
                <tr key={channel} className="border-t border-border/60">
                  <th scope="row" className="p-2 text-left font-medium">{channel}</th>
                  <td className="p-2">{c.local}</td><td className="p-2">{c.senderNew}</td>
                  <td className="p-2">{c.senderExisting}</td><td className="p-2">{c.senderUnknown}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          type="search"
          placeholder="Search by email, source or campaign…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="flex-1 min-w-[220px] rounded border border-input bg-background px-2 py-1 text-sm"
        />
        <button
          type="button"
          onClick={downloadCsv}
          disabled={subscribers.length === 0}
          className="rounded border border-input px-3 py-1 text-sm disabled:opacity-50"
        >
          Download CSV
        </button>
        <button
          type="button"
          onClick={deleteSelected}
          disabled={busy || selected.size === 0}
          className="rounded border border-destructive px-3 py-1 text-sm text-destructive disabled:opacity-50"
        >
          {busy ? "Deleting…" : `Delete selected${selected.size ? ` (${selected.size})` : ""}`}
        </button>
      </div>

      {error && <div className="mt-2 text-xs text-destructive">{error}</div>}

      <div className="mt-3 max-h-96 overflow-auto rounded border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="w-8 px-2 py-2 text-left">
                <input
                  type="checkbox"
                  aria-label="Select all visible"
                  checked={allVisibleSelected}
                  onChange={toggleAllVisible}
                />
              </th>
              <th className="px-2 py-2 text-left">Email</th>
              <th className="px-2 py-2 text-left whitespace-nowrap">Signup date</th>
              <th className="px-2 py-2 text-left">Original source</th>
              <th className="px-2 py-2 text-left">Signup source</th>
              <th className="px-2 py-2 text-left">Browser / time</th>
              <th className="px-2 py-2 text-left">Publication / placement</th>
              <th className="px-2 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((s) => (
              <tr key={s.id} className="border-t border-border/60">
                <td className="px-2 py-2 align-middle">
                  <input
                    type="checkbox"
                    aria-label={`Select ${s.email}`}
                    checked={selected.has(s.id)}
                    onChange={() => toggleOne(s.id)}
                  />
                </td>
                <td className="px-2 py-2 align-middle break-all">{s.email}</td>
                <td className="px-2 py-2 align-middle whitespace-nowrap text-muted-foreground">
                  {formatSignupDate(s.created_at)}
                </td>
                <td className="px-2 py-2 align-middle">{s.acquisition?.first_channel ?? "—"}</td>
                <td className="px-2 py-2 align-middle">
                  {acquisitionLabel(s)}
                  {s.acquisition?.conversion_utm_campaign && <div className="text-xs break-all text-muted-foreground">{s.acquisition.conversion_utm_campaign}</div>}
                  {s.acquisition?.attribution_method === "historical_timestamp_match" && <div className="text-xs text-muted-foreground">Historical match (inferred)</div>}
                  {s.acquisition?.sender_already_subscribed === true && <div className="text-xs text-muted-foreground">Already in Sender</div>}
                </td>
                <td className="px-2 py-2 align-middle whitespace-nowrap">
                  {s.acquisition?.visitor_status === "first_time_browser" ? "First recorded visit" : s.acquisition?.visitor_status === "returning_browser" ? "Returning browser" : "Unknown"}
                  <div className="text-xs text-muted-foreground">{formatElapsed(s.acquisition?.seconds_from_first_visit)}</div>
                </td>
                <td className="px-2 py-2 align-middle">
                  {s.acquisition?.publication_title ?? (s.acquisition?.signup_publication_path || s.acquisition?.last_publication_id ? "Publication title unavailable" : "—")}
                  {s.source && <div className="text-xs text-muted-foreground">{s.source}</div>}
                </td>
                <td className="px-2 py-2 align-middle text-right">
                  <button
                    type="button"
                    onClick={() => deleteOne(s)}
                    disabled={busy}
                    className="rounded border border-destructive px-2 py-1 text-xs text-destructive disabled:opacity-50"
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={8} className="px-2 py-4 text-center text-muted-foreground">
                  {subscribers.length > 0
                    ? "No matches for that search."
                    : loading
                      ? "Loading subscribers…"
                      : failed
                        ? "Subscribers could not be loaded."
                        : "No subscribers yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
