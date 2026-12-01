import { getSupabaseAdmin } from "@/integrations/supabase/ext.server";

// Only read current publication and maintenance state here. No tracking,
// redirects, file transfer, or access decision can happen before the gates.
// Reuse is strictly per Request, never across visitors or across navigations.
const pending = new WeakMap<Request, ReturnType<typeof createPreflight>>();

function createPreflight(request: Request, id: string, adminBypass: boolean) {
  const timings: string[] = [];
  const maintenance = (async (): Promise<Response | null> => {
    if (adminBypass) return null;
    const started = performance.now();
    try {
      const { maintenanceGate } = await import("@/lib/maintenance.server");
      return await maintenanceGate(new URL(request.url).pathname);
    } finally {
      timings.push(`maintenance;dur=${(performance.now() - started).toFixed(1)}`);
    }
  })();
  const publication = (async () => {
    const started = performance.now();
    try {
      const admin = getSupabaseAdmin();
      const result = await admin.from("pdfs")
        .select("title, file_path, published, parsha_key, publication, jewish_year")
        .eq("id", id)
        .maybeSingle();
      return { admin, ...result };
    } finally {
      timings.push(`pdf_lookup;dur=${(performance.now() - started).toFixed(1)}`);
    }
  })();
  // Attach rejection handlers immediately, even if a security gate later
  // denies the request and the route never consumes these read-only results.
  const result = Promise.allSettled([maintenance, publication] as const);
  return { id, adminBypass, result, timings };
}

export function getPdfDeliveryPreflight(request: Request, id: string, adminBypass = false) {
  const existing = pending.get(request);
  if (existing && existing.id === id && existing.adminBypass === adminBypass) return existing;
  const preflight = createPreflight(request, id, adminBypass);
  pending.set(request, preflight);
  return preflight;
}

// Called only after country denial and legacy redirects, before slower VPN
// and city checks. Admin requests stay on their ordinary authenticated path.
export function primePdfDelivery(request: Request): void {
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.searchParams.get("admin") === "1") return;
  const match = /^\/view\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(pdf|download)$/i.exec(url.pathname);
  if (!match) return;
  getPdfDeliveryPreflight(request, match[1]);
}
