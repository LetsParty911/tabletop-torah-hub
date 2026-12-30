import { describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  handler: null as null | ((input: { request: Request }) => Promise<Response>),
  persisted: new Map<string, Record<string, unknown>>(),
  upsert: vi.fn(),
}));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: { server: { handlers: { POST: typeof mocks.handler } } }) => { mocks.handler = options.server.handlers.POST; return options; } }));
vi.mock('@/lib/rate-limit.server', () => ({ checkRateLimit: async () => true }));
vi.mock('@/lib/request-telemetry.server', () => ({ isAdminPath: () => false, isAutomatedAgent: () => false, getRequestTelemetry: () => ({ userAgent: 'Mozilla/5.0 Chrome', ipAddress: null }) }));
vi.mock('@/lib/internal-marker.server', () => ({ isInternalRequest: async () => false }));
vi.mock('@/lib/ip-geo.server', () => ({ resolveApproximateGeo: async () => ({ country: 'US', region: null, city: null, postalCode: null, geoSource: 'country_only', provider: null, reliability: null, networkType: null }) }));
vi.mock('@/integrations/supabase/ext.server', () => ({ getSupabaseAdmin: () => ({ from: () => ({ upsert: mocks.upsert }) }) }));
import './events';
describe('bundle ingestion persistence contract with isolated storage', () => {
  it('persists distinct keys and edition/attribution once, preserving the same event ID across retries', async () => {
    mocks.upsert.mockImplementation(async (rows: Record<string, unknown>[], options: unknown) => {
      expect(options).toEqual({ onConflict: 'event_id', ignoreDuplicates: true });
      for (const row of rows) if (!mocks.persisted.has(String(row['event_id']))) mocks.persisted.set(String(row['event_id']), row);
      return { error: null };
    });
    const events = ['children', 'family', 'deeper'].map(key => ({ event_id: `bundle-${key}`, event_name: 'bundle_download', visitor_id: 'qualified-browser', session_id: 'existing-session', path: '/', occurred_at: '2026-11-26T04:08:00Z', parsha: 'Vayishlach', jewish_year: 5787, source_group: 'OurKehilla', metadata: { bundle_key: key, jewish_year: 5787 } }));
    const handler = mocks.handler;
    if (!handler) throw new Error('Missing POST handler');
    for (let retry = 0; retry < 2; retry++) {
      const response = await handler({ request: new Request('https://example.test/api/events', { method: 'POST', body: JSON.stringify({ events }) }) });
      expect(response.status).toBe(204);
    }
    expect(mocks.persisted.size).toBe(3);
    expect([...mocks.persisted.values()].map(row => (row['metadata'] as Record<string, unknown>)['bundle_key'])).toEqual(['children', 'family', 'deeper']);
    expect(mocks.persisted.get('bundle-children')).toMatchObject({ publication_id: null, publication_title: null, visitor_id: 'qualified-browser', session_id: 'existing-session', parsha: 'Vayishlach', jewish_year: 5787, occurred_at: '2026-11-26T04:08:00.000Z', source_group: 'OurKehilla' });
  });
  it('persists a diagnostic separately from a bundle download action', async () => {
    mocks.persisted.clear();
    mocks.upsert.mockImplementation(async (rows: Record<string, unknown>[]) => {
      for (const row of rows) mocks.persisted.set(String(row['event_id']), row);
      return { error: null };
    });
    const handler = mocks.handler;
    if (!handler) throw new Error('Missing POST handler');
    const event = { event_id: 'bundle-failure', event_name: 'bundle_diagnostic', visitor_id: 'qualified-browser', session_id: 'existing-session', path: '/', parsha: 'Vayishlach', jewish_year: 5787, metadata: { bundle_key: 'children', stage: 'prepare_failed', failure_code: 'http_error', http_status: 503, preparation_id: 'prep-1' } };
    const response = await handler({ request: new Request('https://example.test/api/events', { method: 'POST', body: JSON.stringify({ events: [event] }) }) });
    expect(response.status).toBe(204);
    expect(mocks.persisted.get('bundle-failure')).toMatchObject({ event_name: 'bundle_diagnostic', metadata: event.metadata });
  });
  it('accepts My Shabbos Table print-copy steps without attaching them to a publication', async () => {
    mocks.persisted.clear();
    mocks.upsert.mockImplementation(async (rows: Record<string, unknown>[]) => {
      for (const row of rows) if (!mocks.persisted.has(String(row['event_id']))) mocks.persisted.set(String(row['event_id']), row);
      return { error: null };
    });
    const handler = mocks.handler;
    if (!handler) throw new Error('Missing POST handler');
    const events = ['prepare', 'ready', 'open'].map(action => ({ event_id: `table-${action}`, event_name: 'my_table_pdf', visitor_id: 'qualified-browser', session_id: 'existing-session', path: '/', metadata: { feature: 'shabbos_table', action, attempt_id: 'attempt-1', count: 3 } }));
    for (let retry = 0; retry < 2; retry++) {
      const response = await handler({ request: new Request('https://example.test/api/events', { method: 'POST', body: JSON.stringify({ events }) }) });
      expect(response.status).toBe(204);
    }
    expect(mocks.persisted.size).toBe(3);
    expect(mocks.persisted.get('table-open')).toMatchObject({ event_name: 'my_table_pdf', publication_id: null, metadata: { action: 'open', attempt_id: 'attempt-1' } });
  });
  it('accepts packet reordering and layout changes once each', async () => {
    mocks.persisted.clear();
    mocks.upsert.mockImplementation(async (rows: Record<string, unknown>[]) => {
      for (const row of rows) if (!mocks.persisted.has(String(row['event_id']))) mocks.persisted.set(String(row['event_id']), row);
      return { error: null };
    });
    const handler = mocks.handler;
    if (!handler) throw new Error('Missing POST handler');
    const base = { visitor_id: 'qualified-browser', session_id: 'existing-session', path: '/' };
    const events = [
      { ...base, event_id: 'reorder-1', event_name: 'my_table_reorder', metadata: { feature: 'shabbos_table', direction: 'up', count: 3 } },
      { ...base, event_id: 'view-1', event_name: 'view_mode_change', metadata: { view: 'list', placement: 'homepage_weekly' } },
      { ...base, event_id: 'unknown-1', event_name: 'made_up_event', metadata: {} },
    ];
    for (let retry = 0; retry < 2; retry++) {
      const response = await handler({ request: new Request('https://example.test/api/events', { method: 'POST', body: JSON.stringify({ events }) }) });
      expect(response.status).toBe(204);
    }
    expect([...mocks.persisted.keys()].sort()).toEqual(['reorder-1', 'view-1']);
    expect(mocks.persisted.get('reorder-1')).toMatchObject({ event_name: 'my_table_reorder', publication_id: null, metadata: { direction: 'up' } });
  });
});
describe('install and calendar ingestion with isolated storage', () => {
  it('normalizes compatible event families, rejects invalid action claims and deduplicates retries', async () => {
    mocks.persisted.clear();
    mocks.upsert.mockImplementation(async (rows: Record<string, unknown>[], options: unknown) => {
      expect(options).toEqual({ onConflict: 'event_id', ignoreDuplicates: true });
      for (const row of rows) if (!mocks.persisted.has(String(row.event_id))) mocks.persisted.set(String(row.event_id), row);
      return { error: null };
    });
    const base = { visitor_id: 'test-browser', session_id: 'test-session', path: '/' };
    const events = [
      { ...base, event_id: 'install-click', event_name: 'app_install', metadata: { action: 'button_click', placement: 'signup', email: 'synthetic@example.invalid' } },
      { ...base, event_id: 'install-accepted', event_name: 'app_install', metadata: { action: 'prompt_accepted' } },
      { ...base, event_id: 'install-complete', event_name: 'app_install', metadata: { action: 'installed' } },
      { ...base, event_id: 'calendar-old', event_name: 'calendar_reminder', metadata: { action: 'request', method: 'ics', placement: 'engagement_reminder' } },
      { ...base, event_id: 'calendar-new', event_name: 'calendar_reminder', metadata: { action: 'provider_click', provider: 'google', placement: 'homepage' } },
      { ...base, event_id: 'calendar-invalid', event_name: 'calendar_reminder', metadata: { action: 'saved', provider: 'google', placement: 'homepage' } },
      { ...base, event_id: 'install-invalid', event_name: 'app_install', metadata: { action: 'manual_completed' } },
    ];
    const handler = mocks.handler!;
    for (let retry = 0; retry < 2; retry++) {
      const response = await handler({ request: new Request('https://example.test/api/events', { method: 'POST', body: JSON.stringify({ events }) }) });
      expect(response.status).toBe(204);
    }
    expect(mocks.persisted.size).toBe(5);
    expect(mocks.persisted.get('install-click')?.metadata).toEqual({ action: 'click', placement: 'homepage' });
    expect(mocks.persisted.get('install-accepted')?.metadata).toEqual({ action: 'prompt_accepted' });
    expect(mocks.persisted.get('install-complete')?.metadata).toEqual({ action: 'browser_installed' });
    expect(mocks.persisted.get('calendar-old')?.metadata).toEqual({ action: 'request', placement: 'pdf_return', provider: 'ics' });
    expect(mocks.persisted.get('calendar-new')?.metadata).toEqual({ action: 'request', placement: 'homepage', provider: 'google' });
  });
});
