// Disposable production-configured browser regression. No real Supabase or Vercel request.
// Build with VERCEL_ENV=production NEXT_PUBLIC_SITE_URL=https://dekho-analytics.invalid
// NEXT_PUBLIC_SUPABASE_URL=https://supabase-analytics.invalid NEXT_PUBLIC_SUPABASE_ANON_KEY=test-public-key
// npm run build, then run this script with POLL_SHARE_TOOLS_DIR set to a Playwright install.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';

const require = createRequire(path.resolve(process.env.POLL_SHARE_TOOLS_DIR || '/tmp/dekho-share-test', 'package.json'));
const { chromium } = require('playwright');
const local = 'http://127.0.0.1:3921', site = 'https://dekho-analytics.invalid', backend = 'https://supabase-analytics.invalid';
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3921'], { stdio: 'inherit' });
let browser, created;
const attempts = [], errors = [];
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(local)).ok) break; } catch { /* Starting. */ }
    if (i === 60 || app.exitCode !== null) throw new Error('App did not start');
    await delay(1000);
  }
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  // Route the artificial HTTPS production origin to our local Next server.
  await context.route(site + '/**', async route => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: local + url.pathname + url.search });
    await route.fulfill({ response });
  });
  // Every data RPC is mocked; the new RPC intentionally does not exist.
  await context.route(backend + '/**', async route => {
    const request = route.request(), rpc = new URL(request.url()).pathname.split('/').pop();
    const headers = { 'access-control-allow-origin': site, 'access-control-allow-headers': request.headers()['access-control-request-headers'] || '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'content-type': 'application/json' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const input = request.postDataJSON();
    if (rpc === 'record_analytics_event') {
      attempts.push({ input, headers: request.headers() });
      if (input.p_event === 'poll_create') await delay(1800); // analytics cannot delay the UI
      return route.fulfill({ status: 404, headers, body: JSON.stringify({ code: 'PGRST202', message: 'RPC not installed yet' }) });
    }
    if (rpc === 'create_poll') {
      created = { id: input.p_id, name: input.p_name, note: input.p_note, groupName: input.p_group_name, titleIds: input.p_title_ids, deadline: input.p_deadline, creator: { id: 'this-device', name: input.p_creator_name }, ballots: {} };
      return route.fulfill({ headers, body: JSON.stringify(created) });
    }
    return route.fulfill({ headers, body: JSON.stringify(rpc === 'read_poll' ? created ?? null : rpc === 'poll_streak' ? 0 : []) });
  });
  await context.route('https://wa.me/**', route => route.fulfill({ body: 'WhatsApp link received' }));
  await context.addInitScript(() => {
    localStorage.setItem('dekho-prototype-v0', JSON.stringify({ state: { prefs: { name: 'Private Name', avatarId: 'lagoon', services: ['netflix'], languages: ['English'], freeOnly: false }, onboardingComplete: true, shortlist: ['vikram', 'kaithi'], watchlist: [], recentSearches: [], personalRatings: {} }, version: 0 }));
    localStorage.setItem('dekho-splash-seen', '1');
    window.copiedLinks = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => window.copiedLinks.push(text) } });
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(site + '/poll/new?tester=ROUND-1');
  await page.locator('#poll-group').waitFor();
  assert.equal(await page.locator('#poll-group').inputValue(), '');
  await page.locator('#poll-note').fill('Private Note');
  await page.getByRole('button', { name: 'Create poll', exact: true }).click();
  await page.getByRole('heading', { name: 'Poll ready' }).waitFor();
  assert.equal(created.groupName, '');
  const link = site + '/p/' + created.id;
  assert.equal(await page.locator('.poll-voting-link').textContent(), link);
  await page.getByRole('button', { name: 'Copy link' }).click();
  await page.getByRole('status').filter({ hasText: 'Copied' }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.copiedLinks), [link]);
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name: 'Send to WhatsApp' }).click()]);
  await popup.waitForLoadState();
  assert.equal(new URL(popup.url()).searchParams.get('text'), 'Help me pick what to watch. Vote here 🎬 ' + link);
  await popup.close();
  for (let i = 0; i < 60 && attempts.length < 4; i++) await delay(100);
  assert.deepEqual(attempts.map(a => a.input.p_event), ['app_open','poll_create','poll_share','poll_share']);
  assert.equal(attempts[1].input.p_purpose, 'solo');
  assert.deepEqual(attempts.slice(2).map(a => a.input.p_share_method), ['copy','whatsapp']);
  for (const attempt of attempts) {
    assert.equal(attempt.input.p_tester_tag, 'round-1');
    assert.equal(attempt.input.p_session_id, attempts[0].input.p_session_id);
    assert.equal(attempt.headers['x-dekho-device'], undefined);
    assert.equal(attempt.headers.referer, undefined);
    assert.equal(attempt.headers.cookie, undefined);
    assert.doesNotMatch(JSON.stringify(attempt.input), /Private Name|Private Note/);
  }
  await delay(2000); // allow the delayed missing-function response to finish
  assert.deepEqual(errors, []);
  assert.equal(await page.getByRole('heading', { name: 'Poll ready' }).count(), 1);
  console.log('PASS: production-configured browser, missing analytics RPC (404), delayed telemetry, poll creation with empty group, copy and WhatsApp, anonymous bounded payloads, no UI errors.');
} finally {
  await browser?.close();
  app.kill('SIGTERM');
}
