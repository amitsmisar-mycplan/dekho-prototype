// Build first (local/demo mode): npm run build
// Browser setup is the same as verify-poll-share.mjs (external Playwright install).
// POLL_SHARE_TOOLS_DIR=/tmp/dekho-share-test node scripts/verify-poll-purpose.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';

const require = createRequire(path.join(process.env.POLL_SHARE_TOOLS_DIR || '/tmp/dekho-share-test', 'package.json'));
const { chromium } = require('playwright');
const origin = 'http://127.0.0.1:3920';
const screenshots = process.env.POLL_PURPOSE_SCREENSHOTS || 'docs/poll-purpose';
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3920'], { stdio: 'inherit' });
const soloName = 'Help me pick what to watch';
const togetherName = 'What should we watch together?';
const soloPlaceholder = "e.g. Something light, I've had a long day";
const togetherPlaceholder = 'e.g. Snacks are sorted, just need a film';
let browser;
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(origin)).ok) break; } catch { /* Server starting. */ }
    if (i === 60 || app.exitCode !== null) throw new Error('Production app did not start');
    await delay(1000);
  }
  await mkdir(screenshots, { recursive: true });
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const viewport = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' };
  const context = await browser.newContext(viewport);
  await context.addInitScript(() => {
    if (!localStorage.getItem('dekho-prototype-v0')) localStorage.setItem('dekho-prototype-v0', JSON.stringify({ state: { prefs: { name: 'Amit', avatarId: 'lagoon', services: ['netflix', 'prime-video'], languages: ['English'], freeOnly: false }, onboardingComplete: true, shortlist: ['vikram', 'kaithi'], watchlist: [], recentSearches: [], personalRatings: {} }, version: 0 }));
    localStorage.setItem('dekho-splash-seen', '1');
    window.pollCreateEvents = [];
    const info = console.info.bind(console);
    console.info = (...args) => { if (args[1] === 'poll_create') window.pollCreateEvents.push(args[2]); info(...args); };
  });
  const page = await context.newPage();
  const telemetryRequests = [];
  context.on('request', request => { if (request.url().includes('/rpc/record_analytics_event')) telemetryRequests.push(request.url()); });
  const shot = (target, file, fullPage = false) => target.screenshot({ path: path.join(screenshots, file), animations: 'disabled', fullPage });
  // A long-form capture keeps the fixed bottom navigation from covering the note.
  async function formShot(file) {
    await page.setViewportSize({ width: 390, height: 1800 });
    await shot(page, file, true);
    await page.setViewportSize(viewport.viewport);
  }
  await page.goto(origin + '/?tester=ROUND-1');
  await page.getByRole('heading', { name: 'What are you watching today?', exact: true }).waitFor();
  assert.equal(await page.getByText('What are you in the mood for?', { exact: true }).count(), 1);
  await page.waitForFunction(() => localStorage.getItem('dekho-analytics-tester-v1') === 'round-1');
  await shot(page, 'home.png');

  const name = page.locator('#poll-name'), note = page.locator('#poll-note');
  const purpose = page.getByRole('group', { name: "What's this poll for?" });
  const solo = purpose.getByRole('radio', { name: 'Help me pick', exact: true });
  const together = purpose.getByRole('radio', { name: "We're watching together", exact: true });
  async function openForm() {
    await page.goto(origin + '/poll/new');
    await solo.waitFor();
    assert.equal(await solo.isChecked(), true);
    assert.equal(await name.inputValue(), soloName);
    assert.equal(await note.inputValue(), '');
    assert.equal(await note.getAttribute('placeholder'), soloPlaceholder);
    assert.equal(await page.locator('#poll-group').inputValue(), '');
  }
  async function checkTogether() {
    assert.equal(await together.isChecked(), true);
    assert.equal(await name.inputValue(), togetherName);
    assert.equal(await note.getAttribute('placeholder'), togetherPlaceholder);
  }
  async function createAndCheck(expectedPurpose, expectedName, expectedNote, messageName) {
    await page.getByRole('button', { name: 'Create poll', exact: true }).click();
    await page.getByRole('heading', { name: 'Poll ready' }).waitFor();
    const votingLink = await page.locator('.poll-voting-link').textContent();
    const url = new URL(votingLink);
    const encoded = url.searchParams.get('poll');
    assert.ok(encoded, 'This regression runs on the local/demo build');
    const snapshot = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    assert.equal(snapshot.name, expectedName);
    assert.equal(snapshot.note, expectedNote);
    assert.equal(snapshot.groupName, undefined);
    assert.equal(Object.hasOwn(snapshot, 'purpose'), false);
    const wa = new URL(await page.getByRole('link', { name: 'Send to WhatsApp' }).getAttribute('href'));
    assert.equal(wa.searchParams.get('text'), `${messageName} Vote here 🎬 ${votingLink}`);
    const events = await page.evaluate(() => window.pollCreateEvents);
    assert.equal(events.length, 1);
    assert.equal(events[0].purpose, expectedPurpose);
    assert.equal(events[0].pollId, snapshot.id);
    return { votingLink, resultPath: await page.getByRole('link', { name: 'See live results' }).getAttribute('href'), snapshot };
  }

  await openForm();
  for (const radio of [solo, together]) assert.ok((await radio.locator('..').boundingBox()).height >= 44, 'Radio label must have a 44px tap target');
  await formShot('form-solo.png');
  // Native radio-group keyboard navigation selects the next/previous radio.
  await solo.focus();
  await solo.press('ArrowDown');
  await checkTogether();
  assert.equal(await note.inputValue(), '');
  await formShot('form-together.png');
  await together.press('ArrowUp');
  assert.equal(await solo.isChecked(), true);
  assert.equal(await name.inputValue(), soloName);
  assert.equal(await note.getAttribute('placeholder'), soloPlaceholder);
  const soloPoll = await createAndCheck('solo', soloName, '', soloName + '.');

  const voterContext = await browser.newContext(viewport);
  voterContext.on('request', request => { if (request.url().includes('/rpc/record_analytics_event')) telemetryRequests.push(request.url()); });
  const voter = await voterContext.newPage();
  await voter.goto(soloPoll.votingLink + '&tester=VOTER-2');
  await voter.getByRole('heading', { name: soloName }).waitFor();
  assert.equal(await voter.getByText('Amit wants your vote', { exact: true }).count(), 1);
  assert.equal(await voter.getByText(soloPlaceholder, { exact: true }).count(), 0);
  assert.equal(await voter.getByText(togetherPlaceholder, { exact: true }).count(), 0);
  assert.equal(await voter.locator('.vote-page > .muted').count(), 0);
  await voter.waitForFunction(() => localStorage.getItem('dekho-analytics-tester-v1') === 'voter-2');
  await shot(voter, 'voter.png', true);

  // Select together by pointer, check a typed note survives both switches.
  await openForm();
  await together.locator('..').click();
  await checkTogether();
  await note.fill('A comedy would be great.');
  await solo.locator('..').click();
  assert.equal(await name.inputValue(), soloName);
  assert.equal(await note.inputValue(), 'A comedy would be great.');
  assert.equal(await note.getAttribute('placeholder'), soloPlaceholder);
  await together.locator('..').click();
  await checkTogether();
  assert.equal(await note.inputValue(), 'A comedy would be great.');
  const togetherPoll = await createAndCheck('together', togetherName, 'A comedy would be great.', togetherName);
  await voter.goto(togetherPoll.votingLink + '&tester=IGNORED');
  await voter.getByRole('heading', { name: togetherName }).waitFor();
  assert.equal(await voter.getByText('Amit wants your vote', { exact: true }).count(), 1);
  assert.equal(await voter.getByText('A comedy would be great.', { exact: true }).count(), 1);

  // Edit the title, then change purpose. The chosen purpose still reaches analytics.
  await openForm();
  await name.fill('Friday picks!');
  await together.locator('..').click();
  assert.equal(await name.inputValue(), 'Friday picks!');
  await solo.locator('..').click();
  assert.equal(await name.inputValue(), 'Friday picks!');
  await createAndCheck('solo', 'Friday picks!', '', 'Friday picks!');

  // Exercise results and winner copy with the established local-demo friend simulation.
  await page.goto(origin + togetherPoll.resultPath + '&demo=1');
  await page.getByText("Amit's poll", { exact: true }).waitFor();
  assert.equal(await page.getByRole('heading', { name: togetherName }).count(), 1);
  await page.getByRole('button', { name: 'Simulate friends' }).click();
  await page.waitForFunction(() => document.querySelector('.vote-race-heading span')?.textContent?.trim() === '4 friends', undefined, { timeout: 15000 });
  await page.getByRole('button', { name: 'Simulate friends' }).waitFor();
  await page.getByRole('button', { name: 'Call it' }).click();
  await page.getByRole('dialog').getByText('The votes are in', { exact: true }).waitFor();
  await shot(page, 'winner.png');
  await page.getByRole('button', { name: 'Close winner reveal' }).click();
  await page.getByRole('heading', { name: 'The votes are in' }).waitFor();
  assert.equal(await page.getByText("Amit's poll", { exact: true }).count(), 1);
  await shot(page, 'results.png', true);

  // History keeps the unnamed polls under the new neutral label.
  await page.goto(origin + '/me?tester=IGNORED');
  await page.getByText('Basic app usage is recorded.', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('dekho-analytics-tester-v1')), 'round-1');
  assert.equal(await voter.evaluate(() => localStorage.getItem('dekho-analytics-tester-v1')), 'voter-2');
  assert.deepEqual(telemetryRequests, [], 'No analytics requests from localhost or demo votes');
  await page.getByRole('heading', { name: /^Other polls ·/ }).waitFor();
  console.log('PASS: native keyboard and pointer radios, both default names/placeholders, edited name, persistent typed note, blank note, saved-name WhatsApp for both purposes, analytics, direct-entry tester tags, first tag wins, no local/demo telemetry, voter/result/winner and history copy.');
} finally {
  await browser?.close();
  app.kill('SIGTERM');
}
