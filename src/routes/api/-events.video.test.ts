import { describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  handler: null as null | ((input: { request: Request }) => Promise<Response>),
  canonical: vi.fn(async (_rows: Record<string, unknown>[], _options?: unknown) => ({ error: null })),
  video: vi.fn(async (_rows: Record<string, unknown>[], _options?: unknown): Promise<{ error: null | { message: string } }> => ({ error: null })),
  internal: false,
  org: 'Comcast Cable Communications, LLC' as string | null,
}));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: { server: { handlers: { POST: typeof mocks.handler } } }) => { mocks.handler = options.server.handlers.POST; return options; } }));
vi.mock('@/lib/rate-limit.server', () => ({ checkRateLimit: async () => true }));
vi.mock('@/lib/request-telemetry.server', () => ({ isAdminPath: () => false, isAutomatedAgent: () => false, getRequestTelemetry: () => ({ userAgent: 'Mozilla/5.0 (iPhone) Mobile', ipAddress: '203.0.113.5' }) }));
vi.mock('@/lib/internal-marker.server', () => ({ isInternalRequest: async () => mocks.internal }));
vi.mock('@/lib/ip-geo.server', () => ({ resolveApproximateGeo: async () => ({ country: 'IL', region: null, city: 'Beit Shemesh', postalCode: null, geoSource: 'country_only', provider: null, reliability: null, networkType: null, asOrganization: mocks.org }) }));
vi.mock('@/integrations/supabase/ext.server', () => ({ getSupabaseAdmin: () => ({ from: () => ({ upsert: mocks.canonical }) }) }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { from: (table: string) => { if (table !== 'intro_video_events') throw new Error('unexpected table ' + table); return { upsert: mocks.video }; } } }));
import './events';

const tags = { utm_source: 'beit_shemesh', utm_medium: 'referral', utm_campaign: 'beit_shemesh_outreach', source_group: 'Referral', landing_path: '/beit' };
const send = async (events: unknown[], origin = 'https://torahforthetable.com') => {
  const handler = mocks.handler;
  if (!handler) throw new Error('Missing POST handler');
  return handler({ request: new Request('https://example.test/api/events', { method: 'POST', headers: { origin }, body: JSON.stringify({ events }) }) });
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
      { event_id: 'vid-1', occurred_at: expect.any(String), visitor_id: 'v', session_id: 's', video: 'tftt-introduction-90s', action: 'start', placement: 'homepage', device_type: 'mobile', watched_seconds: null, play_id: null, traffic_class: 'public', error_code: null },
      { event_id: 'vid-2', occurred_at: expect.any(String), visitor_id: 'v', session_id: 's', video: 'tftt-introduction-90s', action: 'watch_time', placement: 'homepage', device_type: 'mobile', watched_seconds: 41.3, play_id: null, traffic_class: 'public', error_code: null },
    ]);
    expect(JSON.stringify(videoRows)).not.toMatch(/utm|beit|referral|203\.0\.113|iPhone|"IL"|landing/i);
  });

  it('never writes a video-only batch to general analytics', async () => {
    mocks.canonical.mockClear(); mocks.video.mockClear();
    await send([{ event_id: 'vid-3', event_name: 'intro_video', visitor_id: 'v', session_id: 's', path: '/about', metadata: { action: 'impression', placement: 'about' } }]);
    expect(mocks.canonical).not.toHaveBeenCalled();
    expect(mocks.video).toHaveBeenCalledOnce();
  });

  const video = (id: string, action: string, extra: Record<string, unknown> = {}) =>
    ({ event_id: id, event_name: 'intro_video', visitor_id: 'v', session_id: 's', path: '/', metadata: { action, placement: 'homepage', play_id: 'attempt-0001', ...extra } });
  const reset = () => { mocks.canonical.mockClear(); mocks.video.mockClear(); mocks.internal = false; mocks.org = 'Comcast Cable Communications, LLC'; };
  const storedClasses = () => (mocks.video.mock.calls[0]?.[0] ?? []).map((r) => r['traffic_class']);

  it('records owner video activity labelled owner and stores nothing else from that browser', async () => {
    reset(); mocks.internal = true;
    await send([
      { event_id: 'pv-o', event_name: 'page_view', visitor_id: 'v', session_id: 's', path: '/' },
      { event_id: 'ss-o', event_name: 'session_start', visitor_id: 'v', session_id: 's', path: '/' },
      video('vid-o', 'start', { traffic_class: 'public' }),
    ]);
    expect(mocks.canonical).not.toHaveBeenCalled(); // no visit record, so no visitor alert can be queued
    expect(storedClasses()).toEqual(['owner']);
    reset(); mocks.internal = true;
    await send([{ event_id: 'pv-o2', event_name: 'page_view', visitor_id: 'v', session_id: 's', path: '/' }]);
    expect(mocks.canonical).not.toHaveBeenCalled();
    expect(mocks.video).not.toHaveBeenCalled();
  });

  it('labels builder test networks, preview and uncertain traffic instead of calling them public', async () => {
    reset(); mocks.org = 'Lovable Sandbox';
    await send([video('vid-q', 'start')]);
    expect(storedClasses()).toEqual(['automated_qa']);
    reset();
    await send([video('vid-p', 'start')], 'https://id-preview--abc.lovable.app');
    expect(storedClasses()).toEqual(['preview']);
    reset(); mocks.org = null;
    await send([video('vid-u', 'start')]);
    expect(storedClasses()).toEqual(['unknown']);
    reset(); mocks.org = 'Microsoft Corporation';
    await send([video('vid-m', 'start')]);
    expect(storedClasses()).toEqual(['unknown']);
    reset();
    await send([video('vid-r', 'start'), video('vid-e', 'error', { error_code: 'network' }), video('vid-s', 'ended_skipped')]);
    expect((mocks.video.mock.calls[0]?.[0] ?? []).map((r) => [r['action'], r['traffic_class'], r['play_id'], r['error_code']]))
      .toEqual([['start', 'public', 'attempt-0001', null], ['error', 'public', 'attempt-0001', 'network'], ['ended_skipped', 'public', 'attempt-0001', null]]);
  });

  it('before the database update, stores what the table can hold and never an unlabelled owner or test row', async () => {
    reset();
    mocks.video.mockImplementationOnce(async () => ({ error: { message: "Could not find the 'play_id' column of 'intro_video_events' in the schema cache" } }));
    await send([video('vid-a', 'start'), video('vid-b', 'error', { error_code: 'network' })]);
    expect(mocks.video).toHaveBeenCalledTimes(2);
    expect(mocks.video.mock.calls[1]?.[0]).toEqual([
      { event_id: 'vid-a', occurred_at: expect.any(String), visitor_id: 'v', session_id: 's', video: 'tftt-introduction-90s', action: 'start', placement: 'homepage', device_type: 'mobile', watched_seconds: null },
    ]);
    reset(); mocks.internal = true;
    mocks.video.mockImplementationOnce(async () => ({ error: { message: "Could not find the 'play_id' column of 'intro_video_events' in the schema cache" } }));
    await send([video('vid-c', 'start')]);
    expect(mocks.video).toHaveBeenCalledTimes(1); // the owner row is not stored without its label
  });
});
