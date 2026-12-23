import { describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  handler: null as null | ((input: { request: Request }) => Promise<Response>),
  canonical: vi.fn(async (_rows: Record<string, unknown>[], _options?: unknown) => ({ error: null })),
  video: vi.fn(async (_rows: Record<string, unknown>[], _options?: unknown) => ({ error: null })),
}));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: { server: { handlers: { POST: typeof mocks.handler } } }) => { mocks.handler = options.server.handlers.POST; return options; } }));
vi.mock('@/lib/rate-limit.server', () => ({ checkRateLimit: async () => true }));
vi.mock('@/lib/request-telemetry.server', () => ({ isAdminPath: () => false, isAutomatedAgent: () => false, getRequestTelemetry: () => ({ userAgent: 'Mozilla/5.0 (iPhone) Mobile', ipAddress: '203.0.113.5' }) }));
vi.mock('@/lib/internal-marker.server', () => ({ isInternalRequest: async () => false }));
vi.mock('@/lib/ip-geo.server', () => ({ resolveApproximateGeo: async () => ({ country: 'IL', region: null, city: 'Beit Shemesh', postalCode: null, geoSource: 'country_only', provider: null, reliability: null, networkType: null }) }));
vi.mock('@/integrations/supabase/ext.server', () => ({ getSupabaseAdmin: () => ({ from: () => ({ upsert: mocks.canonical }) }) }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { from: (table: string) => { if (table !== 'intro_video_events') throw new Error('unexpected table ' + table); return { upsert: mocks.video }; } } }));
import './events';

const tags = { utm_source: 'beit_shemesh', utm_medium: 'referral', utm_campaign: 'beit_shemesh_outreach', source_group: 'Referral', landing_path: '/beit' };
const send = async (events: unknown[]) => {
  const handler = mocks.handler;
  if (!handler) throw new Error('Missing POST handler');
  return handler({ request: new Request('https://example.test/api/events', { method: 'POST', body: JSON.stringify({ events }) }) });
};

describe('introduction video ingestion', () => {
  it('stores video activity only in its own table, with no referral, campaign or location', async () => {
    const response = await send([
      { event_id: 'pv-1', event_name: 'page_view', visitor_id: 'v', session_id: 's', path: '/', ...tags },
      { event_id: 'vid-1', event_name: 'intro_video', visitor_id: 'v', session_id: 's', path: '/', ...tags, metadata: { video: 'tftt-introduction-90s', action: 'start', placement: 'homepage' } },
      { event_id: 'vid-2', event_name: 'intro_video', visitor_id: 'v', session_id: 's', path: '/', ...tags, metadata: { action: 'watch_time', placement: 'homepage', watched_seconds: 41.26 } },
    ]);
    expect(response.status).toBe(204);

    // The visit itself keeps its campaign attribution, unchanged.
    const canonical = mocks.canonical.mock.calls[0]?.[0] ?? [];
    expect(canonical.map((r) => r['event_name'])).toEqual(['page_view']);
    expect(canonical[0]).toMatchObject({ utm_source: 'beit_shemesh', utm_campaign: 'beit_shemesh_outreach', source_group: 'Referral' });

    const [videoRows, options] = mocks.video.mock.calls[0] ?? [];
    expect(options).toEqual({ onConflict: 'event_id', ignoreDuplicates: true });
    expect(videoRows).toEqual([
      { event_id: 'vid-1', occurred_at: expect.any(String), visitor_id: 'v', session_id: 's', video: 'tftt-introduction-90s', action: 'start', placement: 'homepage', device_type: 'mobile', watched_seconds: null },
      { event_id: 'vid-2', occurred_at: expect.any(String), visitor_id: 'v', session_id: 's', video: 'tftt-introduction-90s', action: 'watch_time', placement: 'homepage', device_type: 'mobile', watched_seconds: 41.3 },
    ]);
    expect(JSON.stringify(videoRows)).not.toMatch(/utm|beit|referral|203\.0\.113|iPhone|"IL"|landing/i);
  });

  it('never writes a video-only batch to general analytics', async () => {
    mocks.canonical.mockClear(); mocks.video.mockClear();
    await send([{ event_id: 'vid-3', event_name: 'intro_video', visitor_id: 'v', session_id: 's', path: '/about', metadata: { action: 'impression', placement: 'about' } }]);
    expect(mocks.canonical).not.toHaveBeenCalled();
    expect(mocks.video).toHaveBeenCalledOnce();
  });
});
