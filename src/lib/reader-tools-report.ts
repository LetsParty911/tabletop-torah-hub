type Row = {
  event_name: string | null;
  visitor_id?: string | null;
  metadata?: Record<string, unknown> | null;
};

// Use the report's already-qualified rows. Never count combined copies as individual PDF requests.
export function readerToolsReport(rows: readonly Row[]) {
  const saves = new Set<string>();
  const ready = new Set<string>();
  const totals = { saves: 0, removes: 0, views: 0, start: 0, ready: 0, failed: 0, open: 0, save: 0 };
  for (const { event_name, visitor_id, metadata } of rows) {
    const action = metadata?.action;
    if (event_name === "filter_change" && metadata?.filter === "favorites") {
      if (action === "save_series") {
        totals.saves++;
        if (visitor_id) saves.add(visitor_id);
      } else if (action === "remove_series") totals.removes++;
      else if (metadata.value === true) totals.views++;
    }
    if (event_name === "my_table_copy") {
      if (action === "ready" && visitor_id) ready.add(visitor_id);
      if (action === "start" || action === "ready" || action === "failed" || action === "open" || action === "save") totals[action]++;
    }
  }
  return { ...totals, savers: saves.size, creators: ready.size };
}
