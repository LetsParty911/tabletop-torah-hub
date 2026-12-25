import { describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  handler: null as null | ((input: { request: Request }) => Promise<Response>),
  rows: [] as Record<string, unknown>[],
}));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: { server: { handlers: { POST: typeof mocks.handler } } }) => { mocks.handler = options.server.handlers.POST; return options; } }));
vi.mock('@/lib/rate-limit.server', () => ({ checkRateLimit: async () => true }));
vi.mock('@/lib/request-telemetry.server', () => ({ isAdminPath: () => false, isAutomatedAgent: () => false, getRequestTelemetry: () => ({ userAgent: 'Mozilla/5.0 Chrome', ipAddress: null }) }));
vi.mock('@/lib/internal-marker.server', () => ({ isInternalRequest: async () => false }));
vi.mock('@/lib/ip-geo.server', () => ({ resolveApproximateGeo: async () => ({ country: 'US', region: null, city: null, postalCode: null, geoSource: 'country_only', provider: null, reliability: null, networkType: null }) }));
vi.mock('@/integrations/supabase/ext.server', () => ({ getSupabaseAdmin: () => ({ from: () => ({ upsert: async (rows: Record<string, unknown>[]) => { mocks.rows.push(...rows); return { error: null }; } }) }) }));
import './events';

describe('song events reach storage', () => {
  it('accepts every song event name with its details', async () => {
    const names = ['song_play_click', 'song_play_start', 'song_qualified', 'song_milestone', 'song_listen', 'song_download_click', 'song_error'];
    const events = names.map((event_name) => ({ event_id: event_name, event_name, visitor_id: 'visitor-1', session_id: 'session-1', path: '/parsha-in-song', metadata: { song_id: 'yesimcha-elokim-vayechi-5787', listened_seconds: 20 } }));
    const response = await mocks.handler!({ request: new Request('https://example.test/api/events', { method: 'POST', body: JSON.stringify({ events }) }) });
    expect(response.status).toBe(204);
    expect(mocks.rows.map((row) => row['event_name'])).toEqual(names);
    expect(mocks.rows[4]).toMatchObject({ metadata: { listened_seconds: 20 } });
  });
});
