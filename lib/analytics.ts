import { supabaseUrl, supabaseAnonKey } from './polls/config';

export const recordedEvents = ['app_open', 'search', 'shortlist_add', 'poll_create', 'poll_share', 'poll_open', 'vote_cast', 'result_view', 'watch_click', 'share_create', 'share_send', 'share_open', 'share_reply'] as const;
type RecordedEvent = typeof recordedEvents[number];
type Event = RecordedEvent | 'checkin_shown' | 'checkin_done' | 'verdict_share' | 'next_poll_start' | 'onboarding_step' | 'onboarding_complete' | 'preferences_edit' | 'title_view' | 'similar_tap' | 'provider_tap';
type Props = Record<string, unknown>;
type StorageAccess = Pick<Storage, 'getItem' | 'setItem'>;
type Config = { deployment: string; siteUrl: string; supabaseUrl: string; key: string };
type Runtime = {
  location: Pick<Location, 'origin' | 'search'>;
  local: StorageAccess;
  session: StorageAccess;
  now: () => Date;
  uuid: () => string;
  fetch: typeof fetch;
};
const tagKey = 'dekho-analytics-tester-v1';
const firstDayKey = 'dekho-analytics-first-day-v1';
const sessionKey = 'dekho-analytics-session-v1';
const openKey = 'dekho-analytics-open-v1';
const shareMethods = ['copy', 'whatsapp', 'result-files', 'result-whatsapp'] as const;
const validTag = (value: unknown): value is string => typeof value === 'string' && value.length >= 1 && value.length <= 40 && !/[^a-z0-9-]/.test(value);
const pollId = (value: unknown) => typeof value === 'string' && value.length === 8 && !/[^A-Za-z0-9_-]/.test(value) ? value : null;
const titleId = (value: unknown) => typeof value === 'string' && value.length >= 1 && value.length <= 100 && !/[^a-z0-9-]/.test(value) ? value : null;
const validSession = (value: string | null): value is string => !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);

export function rememberTesterTag(storage: StorageAccess, search: string): string | null {
  const existing = storage.getItem(tagKey);
  if (validTag(existing)) return existing;
  const raw = new URLSearchParams(search).get('tester');
  // Validate the original ASCII alphabet before lowercasing (no Unicode lookalikes).
  if (!raw || raw.length > 40 || /[^a-zA-Z0-9-]/.test(raw)) return null;
  const tag = raw.toLowerCase();
  storage.setItem(tagKey, tag);
  return tag;
}

export function canSendAnalytics(config: Config, origin: string) {
  try {
    const site = new URL(config.siteUrl), backend = new URL(config.supabaseUrl);
    return config.deployment === 'production' && Boolean(config.key) &&
      site.protocol === 'https:' && site.origin === origin &&
      !['localhost', '127.0.0.1', '[::1]'].includes(site.hostname) &&
      !site.hostname.endsWith('.localhost') && backend.protocol === 'https:';
  } catch { return false; }
}

/** Construct the entire wire payload, never spread arbitrary event props. */
export function eventFields(event: Event, props: Props) {
  if (!recordedEvents.includes(event as RecordedEvent) || props.demo === true) return null;
  const poll = pollId(props.pollId), title = titleId(props.titleId);
  const needsPoll = ['poll_create', 'poll_share', 'poll_open', 'vote_cast', 'result_view'].includes(event);
  const needsTitle = ['shortlist_add', 'vote_cast', 'watch_click'].includes(event);
  const watchShare = ['share_create', 'share_send', 'share_open', 'share_reply'].includes(event);
  const purpose = props.purpose === 'solo' || props.purpose === 'together' ? props.purpose : null;
  const method = shareMethods.find(m => m === props.method) ?? null;
  if ((event === 'share_send' && method !== 'copy' && method !== 'whatsapp') || (needsPoll && !poll) || (needsTitle && !title) || (event === 'poll_create' && !purpose) || (event === 'poll_share' && !method)) return null;
  return {
    p_event: event,
    p_poll_id: needsPoll || event === 'watch_click' ? poll : null,
    p_title_id: needsTitle || watchShare ? title : null,
    p_purpose: event === 'poll_create' ? purpose : null,
    p_share_method: event === 'poll_share' || event === 'share_send' ? method : null,
  };
}

/** Best-effort anonymous write. No poll client, device header, cookies, or referrer. */
export function recordAnalytics(config: Config, runtime: Runtime, event: Event, props: Props = {}) {
  try {
    const tester = rememberTesterTag(runtime.local, runtime.location.search);
    if (!canSendAnalytics(config, runtime.location.origin) || new URLSearchParams(runtime.location.search).has('demo') || props.demo === true) return;
    const fields = eventFields(event, props);
    if (!fields) return;
    const day = runtime.now().toISOString().slice(0, 10);
    let firstDay = runtime.local.getItem(firstDayKey);
    if (!firstDay || !/^\d{4}-\d{2}-\d{2}$/.test(firstDay)) {
      firstDay = day;
      runtime.local.setItem(firstDayKey, day);
    }
    let session = runtime.session.getItem(sessionKey);
    if (!validSession(session)) {
      session = runtime.uuid();
      if (!validSession(session)) return;
      runtime.session.setItem(sessionKey, session);
    }
    const context = { p_tester_tag: tester, p_session_id: session, p_return_visit: firstDay < day };
    const endpoint = new URL('/rest/v1/rpc/record_analytics_event', config.supabaseUrl).href;
    const send = (payload: NonNullable<ReturnType<typeof eventFields>>) => {
      // Missing migration (404), rate limiting, offline and other failures are intentionally ignored.
      void runtime.fetch(endpoint, {
        method: 'POST', headers: { apikey: config.key, ...(config.key.startsWith('eyJ') ? { Authorization: `Bearer ${config.key}` } : {}), 'Content-Type': 'application/json' },
        credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true,
        body: JSON.stringify({ ...payload, ...context }),
      }).catch(() => {});
    };
    const open = `${session}:${day}:${tester ?? ''}`;
    if (runtime.session.getItem(openKey) !== open) {
      runtime.session.setItem(openKey, open);
      send(eventFields('app_open', {})!);
    }
    if (event !== 'app_open') send(fields);
  } catch { /* Storage, crypto or transport unavailable: never affect the UI. */ }
}

const config: Config = {
  deployment: process.env.NODE_ENV === 'production' ? process.env.NEXT_PUBLIC_DEKHO_DEPLOYMENT_ENV ?? '' : '',
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? '',
  supabaseUrl,
  key: supabaseAnonKey,
};

export function track(event: Event, props: Props = {}) {
  // Keep existing local diagnostics, but never log raw props in production.
  if (config.deployment !== 'production') console.info('[analytics]', event, props);
  if (typeof window === 'undefined' || process.env.NODE_ENV === 'test') return;
  try {
    recordAnalytics(config, {
      location: window.location, local: window.localStorage, session: window.sessionStorage,
      now: () => new Date(), uuid: () => window.crypto.randomUUID(), fetch: window.fetch.bind(window),
    }, event, props);
  } catch { /* Accessing browser storage itself can throw. */ }
}
