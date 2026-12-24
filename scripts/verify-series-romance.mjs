// Build first: npm run build
// External Playwright setup: npm install --prefix /tmp/dekho-share-test playwright
// POLL_SHARE_TOOLS_DIR=/tmp/dekho-share-test node scripts/verify-series-romance.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';

const require = createRequire(path.resolve(process.env.POLL_SHARE_TOOLS_DIR || '/tmp/dekho-share-test', 'package.json'));
const { chromium } = require('playwright');
const origin = 'http://127.0.0.1:3922';
const screenshots = process.env.DISCOVERY_SCREENSHOTS || '/tmp/dekho-romance-series-screenshots';
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3922'], { stdio: 'inherit' });
let browser;
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(origin)).ok) break; } catch { /* Server starting. */ }
    if (i === 60 || app.exitCode !== null) throw new Error('Production app did not start');
    await delay(1000);
  }
  await mkdir(screenshots, { recursive: true });
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  async function newContext(languages, freeOnly = false) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    await ctx.addInitScript(({ languages, freeOnly }) => {
      localStorage.setItem('dekho-prototype-v0', JSON.stringify({ state: { prefs: { name: 'Amit', avatarId: 'lagoon', services: freeOnly ? [] : ['netflix','prime-video'], languages, freeOnly }, onboardingComplete: true, shortlist: [], watchlist: [], recentSearches: [], personalRatings: {} }, version: 0 }));
      localStorage.setItem('dekho-splash-seen', '1');
    }, { languages, freeOnly });
    return ctx;
  }
  const context = await newContext(['Hindi','English','Tamil','Telugu','Malayalam','Marathi']);
  const page = await context.newPage();
  const shot = (file) => page.screenshot({ path: path.join(screenshots, file), type: 'jpeg', quality: 87, animations: 'disabled' });
  const waitForCount = async (locator, count) => {
    for (let n = 0; n < 100 && await locator.count() !== count; n++) await delay(50);
    assert.equal(await locator.count(), count);
  };
  await page.goto(origin);
  await page.getByRole('heading', { name: 'What are you in the mood for?' }).waitFor();
  const romance = page.getByRole('button', { name: 'Romance', exact: true });
  await romance.waitFor();
  const series = page.locator('section.discovery-section').filter({ has: page.getByRole('heading', { name: 'Series to start' }) });
  await series.getByRole('heading').waitFor();
  await page.setViewportSize({ width: 390, height: 1180 });
  await series.scrollIntoViewIfNeeded();
  await waitForCount(series.locator('article.movie-card'), 13);
  assert.ok(await romance.isVisible());
  await shot('home.jpg');
  await page.evaluate(() => window.scrollBy({ top: 220, behavior: 'instant' }));
  await delay(100);
  await shot('home-series-row.jpg');
  await page.setViewportSize({ width: 390, height: 1100 });

  await romance.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Romance? Sorted.' }).waitFor();
  const format = dialog.getByRole('group', { name: 'Title format' });
  const all = format.getByRole('radio', { name: 'All', exact: true });
  const movies = format.getByRole('radio', { name: 'Movies', exact: true });
  const shows = format.getByRole('radio', { name: 'Series', exact: true });
  const cards = dialog.locator('.mood-grid .movie-card');
  await waitForCount(cards, 4);
  assert.equal(await all.isChecked(), true);
  for (const option of [all, movies, shows]) assert.ok((await option.locator('..').boundingBox()).height >= 44);
  await all.focus();
  await all.press('ArrowRight');
  assert.equal(await movies.isChecked(), true);
  await waitForCount(cards, 4);
  assert.equal(await dialog.locator('a[href="/t/praktan"]').count(), 0);
  await shot('romance-movies.jpg');
  await movies.press('ArrowRight');
  assert.equal(await shows.isChecked(), true);
  await waitForCount(cards, 4);
  const romanceSeries = await cards.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href')));
  assert.equal(new Set(romanceSeries).size, 4);
  assert.ok(romanceSeries.every(link => ['/t/bandish-bandits','/t/finding-her-edge','/t/little-things','/t/mismatched','/t/permanent-roommates'].includes(link)));
  await shot('romance-series.jpg');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  await page.getByRole('button', { name: 'Laugh', exact: true }).click();
  await dialog.getByRole('heading', { name: 'Laugh? Sorted.' }).waitFor();
  await shows.locator('..').click();
  await waitForCount(cards, 4);
  const seriesLinks = await cards.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href')).sort());
  assert.deepEqual(seriesLinks, ['/t/kota-factory','/t/panchayat','/t/ted-lasso','/t/the-family-man']);
  await shot('mood-series.jpg');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  await page.getByRole('button', { name: 'Family', exact: true }).click();
  await shows.locator('..').click();
  await dialog.getByText('No picks match this mood and format yet.').waitFor();
  assert.equal(await cards.count(), 0);
  await shot('family-series-empty.jpg');
  await dialog.getByRole('button', { name: 'Show all formats' }).click();
  await waitForCount(cards, 4);
  assert.equal(await all.isChecked(), true);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  await page.goto(origin + '/search');
  const searchFormat = page.getByRole('group', { name: 'Title format' });
  const seriesRadio = searchFormat.getByRole('radio', { name: 'Series', exact: true });
  await seriesRadio.locator('..').click();
  const results = page.locator('a.search-result');
  await waitForCount(results, 13);
  assert.ok((await results.allTextContents()).every(text => text.includes('Series') || text.includes('series')));
  await shot('search-series.jpg');
  await page.locator('#title-search').fill('Neena Gupta');
  await waitForCount(results, 1);
  assert.equal(await results.first().getAttribute('href'), '/t/panchayat');
  assert.equal(await page.locator('.person-filmography a[href="/t/badhaai-ho"]').count(), 0);
  await searchFormat.getByRole('radio', { name: 'Movies', exact: true }).locator('..').click();
  await waitForCount(results, 1);
  assert.equal(await results.first().getAttribute('href'), '/t/badhaai-ho');
  assert.equal(await page.locator('.person-filmography a[href="/t/panchayat"]').count(), 0);
  await shot('search-movies.jpg');
  await searchFormat.getByRole('radio', { name: 'All', exact: true }).locator('..').click();
  await waitForCount(results, 2);
  await page.locator('#title-search').fill('Praktan');
  await page.locator('.search-no-results').waitFor();
  assert.equal(await page.locator('a[href="/t/praktan"]').count(), 0);

  // Tamil has no qualifying series; free-only also has fewer than three.
  for (const [languages, freeOnly] of [[['Tamil'], false], [['Hindi','English'], true]]) {
    const sparse = await newContext(languages, freeOnly);
    const p = await sparse.newPage();
    await p.goto(origin);
    await p.getByRole('heading', { name: 'What are you in the mood for?' }).waitFor();
    // Wait for persisted preferences to show, not the default pre-hydration render.
    await p.waitForFunction(() => document.querySelector('.app-scroll') && !document.querySelector('.splash'));
    await delay(300);
    assert.equal(await p.getByRole('heading', { name: 'Series to start' }).count(), 0);
    await sparse.close();
  }
  console.log('PASS: Home Romance and series rail, 44px keyboard/pointer filters, exact genre and format, honest empty state, search browse/title/person filters, blocked titles excluded, sparse/free-only rows hidden.');
} finally {
  await browser?.close();
  app.kill('SIGTERM');
}
