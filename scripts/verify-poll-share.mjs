// Disposable browser regression, with a delayed fake Supabase service.
// npm install --prefix /tmp/dekho-share-test playwright
// /tmp/dekho-share-test/node_modules/.bin/playwright install --with-deps chromium
// node scripts/verify-poll-share.mjs
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';

const require = createRequire(path.join(process.env.POLL_SHARE_TOOLS_DIR || '/tmp/dekho-share-test', 'package.json'));
const { chromium } = require('playwright');
const origin = 'http://127.0.0.1:3917';
let created, releaseCreate, createCount = 0;
const creationGate = new Promise((resolve) => { releaseCreate = resolve; });
const fakeService = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') return res.end();
  let body = '';
  for await (const chunk of req) body += chunk;
  const rpc = req.url?.split('/').pop();
  if (rpc === 'create_poll') {
    createCount++;
    const input = JSON.parse(body);
    await creationGate;
    created = { id: input.p_id, name: input.p_name, note: input.p_note, groupName: input.p_group_name, titleIds: input.p_title_ids, deadline: input.p_deadline, creator: { id: 'this-device', name: input.p_creator_name }, ballots: {} };
    return res.end(JSON.stringify(created));
  }
  res.end(JSON.stringify(rpc === 'read_poll' ? created ?? null : rpc === 'poll_streak' ? 0 : []));
});
await new Promise((resolve) => fakeService.listen(0, '127.0.0.1', resolve));
const serviceUrl = `http://127.0.0.1:${fakeService.address().port}`;
execFileSync(process.execPath, ['scripts/generate-copy-runtime.mjs']);
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--hostname', '127.0.0.1', '--port', '3917'], { env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: serviceUrl, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test-poll-sharing-key' }, stdio: 'inherit' });
let browser;
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(`${origin}/poll/new`)).ok) break; } catch { /* app starting */ }
    if (attempt === 90 || app.exitCode !== null) throw new Error('Test app did not start');
    await delay(1000);
  }
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await context.addInitScript(() => {
    localStorage.setItem('dekho-prototype-v0', JSON.stringify({ state: { prefs: { name: 'Amit', avatarId: 'lagoon', services: ['netflix', 'prime-video'], languages: ['English'], freeOnly: false }, onboardingComplete: true, shortlist: ['vikram', 'kaithi'], watchlist: [], recentSearches: [], personalRatings: {} }, version: 0 }));
    localStorage.setItem('dekho-splash-seen', '1');
    window.copyMode = 'success';
    window.copyWrites = [];
    window.fallbackSelections = [];
    window.shareEvents = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { window.copyWrites.push(text); if (window.copyMode !== 'success') throw new Error('denied'); } } });
    document.execCommand = (command) => { assertCopy(command); window.fallbackSelections.push(window.getSelection()?.toString()); return window.copyMode === 'fallback'; };
    function assertCopy(command) { if (command !== 'copy') throw new Error('Unexpected command'); }
    const info = console.info.bind(console);
    console.info = (...args) => { if (args[1] === 'poll_share') window.shareEvents.push(args[2]); info(...args); };
  });
  await context.route('https://wa.me/**', (route) => route.fulfill({ body: 'WhatsApp link received' }));
  const page = await context.newPage();
  await page.goto(`${origin}/poll/new`);
  await page.locator('#poll-group').waitFor();
  assert.equal(await page.locator('#poll-group').getAttribute('required'), null);
  assert.equal(await page.locator('#poll-group').inputValue(), '');
  const create = page.getByRole('button', { name: 'Create poll', exact: true });
  await create.waitFor();
  assert.equal(await page.getByText('Send to WhatsApp', { exact: true }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Copy link' }).count(), 0);
  await create.evaluate((button) => { button.click(); button.click(); });
  await page.getByRole('status', { name: 'Creating poll' }).waitFor();
  for (let i = 0; !createCount && i < 100; i++) await delay(50);
  assert.equal(createCount, 1);
  assert.equal(await page.getByText('Poll ready', { exact: true }).count(), 0);
  assert.equal(await page.getByText('Send to WhatsApp', { exact: true }).count(), 0);
  releaseCreate();
  await page.getByRole('heading', { name: 'Poll ready' }).waitFor();
  assert.equal(page.url(), `${origin}/poll/new`);
  assert.equal(created.groupName, '');
  assert.equal(created.name, 'What should I watch?');
  const votingLink = `${origin}/p/${created.id}`;
  const whatsapp = page.getByRole('link', { name: 'Send to WhatsApp' });
  const copy = page.getByRole('button', { name: 'Copy link' });
  const fullLink = page.locator('.poll-voting-link');
  assert.equal(await fullLink.textContent(), votingLink);
  assert.equal(new URL(await whatsapp.getAttribute('href')).searchParams.get('text'), `Stuck on what to watch. Pick one for me? 🎬 ${votingLink}`);
  assert.equal(await page.getByRole('link', { name: 'See live results' }).getAttribute('href'), `/p/${created.id}/result`);
  for (const target of [whatsapp, copy, page.getByRole('link', { name: 'See live results' })]) assert.ok((await target.boundingBox()).height >= 44);
  const [popup] = await Promise.all([page.waitForEvent('popup'), whatsapp.click()]);
  await popup.waitForLoadState();
  assert.equal(new URL(popup.url()).origin, 'https://wa.me');
  await popup.close();
  await copy.click();
  await page.getByRole('status').filter({ hasText: 'Copied' }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.copyWrites), [votingLink]);
  await page.evaluate(() => { window.copyMode = 'fallback'; });
  await copy.click();
  await page.getByRole('status').filter({ hasText: 'Copied' }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.fallbackSelections), [votingLink]);
  await page.evaluate(() => { window.copyMode = 'failure'; });
  await copy.click();
  await page.getByText('Press and hold to copy', { exact: true }).waitFor();
  assert.equal(await page.getByRole('status').filter({ hasText: 'Copied' }).count(), 0);
  assert.equal(await page.evaluate(() => window.getSelection()?.toString()), votingLink);
  assert.deepEqual(await page.evaluate(() => window.shareEvents.map((event) => event.method)), ['whatsapp', 'copy', 'copy']);
  await page.getByRole('link', { name: 'See live results' }).click();
  await page.waitForURL(`**/p/${created.id}/result`);
  await page.getByRole('link', { name: 'Send to WhatsApp' }).waitFor();
  assert.equal(await page.locator('.poll-voting-link').textContent(), votingLink);
  assert.equal(new URL(await page.getByRole('link', { name: 'Send to WhatsApp' }).getAttribute('href')).searchParams.get('text'), `Stuck on what to watch. Pick one for me? 🎬 ${votingLink}`);
  await page.evaluate(() => { window.copyMode = 'success'; });
  await page.getByRole('button', { name: 'Copy link' }).click();
  await page.getByRole('status').filter({ hasText: 'Copied' }).waitFor();
  console.log('PASS: delayed creation, double-tap guard, native WhatsApp link, copy success/fallback/failure, analytics, and results-page sharing at 390px.');
} finally {
  releaseCreate();
  await browser?.close();
  app.kill('SIGTERM');
  fakeService.close();
}
