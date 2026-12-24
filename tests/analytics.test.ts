import { describe, expect, it, vi } from 'vitest';
import { canSendAnalytics, eventFields, recordAnalytics, recordedEvents, rememberTesterTag, track } from '@/lib/analytics';

const config = { deployment: 'production', siteUrl: 'https://app.example.com', supabaseUrl: 'https://db.example.com', key: 'eyJpublic-anon-key' };
const uuid = 'c5862af0-548a-4e68-93e5-552ef9f264a8';
const anotherUuid = 'b254fa7b-5fea-4725-9d99-a95c6b994efc';
function storage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
}
function runtime(search = '', local = storage(), session = storage()) {
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response('true'));
  return { location: { origin: config.siteUrl, search }, local, session, now: () => new Date('2026-12-23T12:00:00Z'), uuid: () => uuid, fetch: request };
}
function payloads(browser: ReturnType<typeof runtime>) {
  return browser.fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
}

describe('tester attribution', () => {
  it('accepts only 1–40 ASCII letters, numbers, and hyphens; lowercases and keeps first valid tag', () => {
    const local = storage();
    for (const bad of ['', 'a b', 'x_y', 'a.b', 'é', 'K', 'x\n', 'a'.repeat(41), '+']) {
      expect(rememberTesterTag(local, '?tester=' + encodeURIComponent(bad))).toBeNull();
    }
    expect(rememberTesterTag(local, '?other=1&tester=ROUND-123')).toBe('round-123');
    expect(rememberTesterTag(local, '?tester=second')).toBe('round-123');
    expect(rememberTesterTag(local, '')).toBe('round-123');
    expect(rememberTesterTag(storage(), '?tester=' + 'Z'.repeat(40))).toBe('z'.repeat(40));
    expect(rememberTesterTag(storage(), '?tester=1')).toBe('1');
  });

  it('starts a random tab session, deduplicates app_open, and flags a later UTC day', () => {
    const browser = runtime('?tester=FIRST');
    recordAnalytics(config, browser, 'search', { query: 'private query' });
    recordAnalytics(config, browser, 'app_open');
    recordAnalytics(config, browser, 'app_open');
    expect(payloads(browser).map(p => p.p_event)).toEqual(['app_open', 'search']);
    expect(payloads(browser)[0]).toMatchObject({ p_tester_tag: 'first', p_session_id: uuid, p_return_visit: false });
    browser.location.search = '?tester=another';
    browser.now = () => new Date('2026-12-24T00:00:00Z');
    recordAnalytics(config, browser, 'app_open');
    expect(payloads(browser)[2]).toMatchObject({ p_event: 'app_open', p_tester_tag: 'first', p_session_id: uuid, p_return_visit: true });
    const nextTab = runtime('', browser.local);
    nextTab.uuid = () => anotherUuid;
    nextTab.now = browser.now;
    recordAnalytics(config, nextTab, 'app_open');
    expect(payloads(nextTab)[0]).toMatchObject({ p_tester_tag: 'first', p_session_id: anotherUuid, p_return_visit: true });
  });

  it('attributes an untagged session when it first receives a valid tag', () => {
    const browser = runtime();
    recordAnalytics(config, browser, 'app_open');
    browser.location.search = '?tester=BETA';
    recordAnalytics(config, browser, 'app_open');
    recordAnalytics(config, browser, 'app_open');
    expect(payloads(browser).map(p => p.p_tester_tag)).toEqual([null, 'beta']);
  });
});

describe('production-only anonymous telemetry', () => {
  it('requires the canonical HTTPS site and a production Vercel deployment', () => {
    expect(canSendAnalytics(config, config.siteUrl)).toBe(true);
    for (const deployment of ['preview', 'development', '', 'test']) {
      const browser = runtime('?tester=beta');
      recordAnalytics({ ...config, deployment }, browser, 'app_open');
      expect(browser.fetch).not.toHaveBeenCalled();
    }
    for (const origin of ['http://localhost:3000', 'https://localhost', 'https://preview.example.com', 'https://127.0.0.1', 'https://app.example.com.evil.test']) {
      const browser = runtime();
      browser.location.origin = origin;
      recordAnalytics(config, browser, 'app_open');
      expect(browser.fetch).not.toHaveBeenCalled();
    }
    expect(canSendAnalytics({ ...config, siteUrl: 'https://localhost' }, 'https://localhost')).toBe(false);
    expect(canSendAnalytics({ ...config, key: '' }, config.siteUrl)).toBe(false);
    expect(canSendAnalytics({ ...config, supabaseUrl: '' }, config.siteUrl)).toBe(false);
  });

  it('excludes demo pages, synthetic votes, and non-allowlisted events', () => {
    const demo = runtime('?demo=1&tester=beta');
    recordAnalytics(config, demo, 'app_open');
    recordAnalytics(config, demo, 'vote_cast', { pollId: 'Ab1def_-', titleId: 'vikram' });
    expect(demo.fetch).not.toHaveBeenCalled();
    const browser = runtime();
    recordAnalytics(config, browser, 'vote_cast', { pollId: 'Ab1def_-', titleId: 'vikram', demo: true });
    recordAnalytics(config, browser, 'title_view', { titleId: 'vikram' });
    expect(browser.fetch).not.toHaveBeenCalled();
  });

  it('sends every allowed event with only explicit permitted fields and no identity or referrer', () => {
    const browser = runtime('?tester=R-1');
    const props = { pollId: 'Ab1def_-', titleId: 'vikram', purpose: 'solo', method: 'whatsapp', query: 'private search', name: 'Private Name', note: 'private note', deviceId: 'private-device', titleIds: ['kaithi'], score: 1 };
    for (const event of recordedEvents) recordAnalytics(config, browser, event, props);
    const rows = payloads(browser);
    expect(rows.map(row => row.p_event)).toEqual(recordedEvents);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(['p_event', 'p_poll_id', 'p_purpose', 'p_return_visit', 'p_session_id', 'p_share_method', 'p_tester_tag', 'p_title_id'].sort());
      expect(JSON.stringify(row)).not.toMatch(/private|kaithi/i);
      expect(row.p_tester_tag).toBe('r-1');
    }
    expect(rows.find(r => r.p_event === 'search')).toMatchObject({ p_poll_id: null, p_title_id: null, p_purpose: null, p_share_method: null });
    expect(rows.find(r => r.p_event === 'poll_create')).toMatchObject({ p_poll_id: props.pollId, p_title_id: null, p_purpose: 'solo', p_share_method: null });
    expect(rows.find(r => r.p_event === 'poll_share')).toMatchObject({ p_poll_id: props.pollId, p_share_method: 'whatsapp' });
    expect(rows.find(r => r.p_event === 'vote_cast')).toMatchObject({ p_poll_id: props.pollId, p_title_id: 'vikram' });
    expect(browser.fetch.mock.calls[0][0]).toBe('https://db.example.com/rest/v1/rpc/record_analytics_event');
    expect(browser.fetch.mock.calls[0][1]).toMatchObject({ method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true, headers: { apikey: config.key, Authorization: 'Bearer ' + config.key, 'Content-Type': 'application/json' } });
    expect(Object.keys(browser.fetch.mock.calls[0][1]!.headers!)).not.toContain('x-dekho-device');
    expect(eventFields('poll_create', { ...props, purpose: 'together' })?.p_purpose).toBe('together');
    expect(eventFields('watch_click', { titleId: 'vikram' })?.p_poll_id).toBeNull();
  });

  it('tracks share stages without custom titles, reply choices or share identifiers', () => {
    const browser = runtime('?tester=watch');
    const privateProps = { name: 'Private Name', take: 'Private Take', title: 'Private custom title', shareId: uuid, reply: 'seen' };
    recordAnalytics(config, browser, 'share_create', { ...privateProps, titleId: null });
    recordAnalytics(config, browser, 'share_send', { ...privateProps, titleId: 'panchayat', method: 'copy' });
    recordAnalytics(config, browser, 'share_open', privateProps);
    recordAnalytics(config, browser, 'share_reply', privateProps);
    const rows = payloads(browser);
    expect(rows.map(row => row.p_event)).toEqual(['app_open','share_create','share_send','share_open','share_reply']);
    expect(rows[1]).toMatchObject({ p_title_id: null, p_poll_id: null, p_share_method: null });
    expect(rows[2]).toMatchObject({ p_title_id: 'panchayat', p_share_method: 'copy', p_poll_id: null });
    expect(JSON.stringify(rows)).not.toMatch(/Private|shareId|seen/);
    expect(eventFields('share_send', { method: 'result-files' })).toBeNull();
    expect(eventFields('share_send', {})).toBeNull();
  });

  it('rejects unsupported events and invalid required identifiers and enum values', () => {
    expect(eventFields('poll_open', { pollId: 'x' })).toBeNull();
    expect(eventFields('poll_open', { pollId: 'abcdefg!' })).toBeNull();
    expect(eventFields('shortlist_add', { titleId: 'x'.repeat(101) })).toBeNull();
    expect(eventFields('shortlist_add', { titleId: 'abc\n' })).toBeNull();
    expect(eventFields('poll_create', { pollId: 'Ab1def_-', purpose: 'other' })).toBeNull();
    expect(eventFields('poll_share', { pollId: 'Ab1def_-', method: 'other' })).toBeNull();
    expect(eventFields('vote_cast', { pollId: 'Ab1def_-', titleId: 'vikram', demo: true })).toBeNull();
  });

  it('does not throw or await even before the migration, on offline, or with blocked storage', async () => {
    const browser = runtime();
    browser.fetch.mockResolvedValue(new Response(JSON.stringify({ code: 'PGRST202' }), { status: 404 }));
    expect(recordAnalytics(config, browser, 'poll_create', { pollId: 'Ab1def_-', purpose: 'solo' })).toBeUndefined();
    browser.fetch.mockRejectedValue(new Error('offline'));
    expect(() => recordAnalytics(config, browser, 'poll_share', { pollId: 'Ab1def_-', method: 'copy' })).not.toThrow();
    await Promise.resolve();
    browser.fetch.mockImplementation(() => { throw new Error('transport disabled'); });
    expect(() => recordAnalytics(config, browser, 'poll_open', { pollId: 'Ab1def_-' })).not.toThrow();
    browser.local.getItem = () => { throw new Error('storage disabled'); };
    expect(() => recordAnalytics(config, browser, 'app_open')).not.toThrow();
    expect(() => track('app_open')).not.toThrow();
  });
});
