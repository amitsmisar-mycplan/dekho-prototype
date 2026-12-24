// Build with the disposable configuration below; no request reaches a live Supabase:
// VERCEL_ENV=production NEXT_PUBLIC_SITE_URL=https://watch-app.invalid \
// NEXT_PUBLIC_SUPABASE_URL=https://watch-share.invalid NEXT_PUBLIC_SUPABASE_ANON_KEY=test-public-key npm run build
// Set POLL_SHARE_TOOLS_DIR and ANALYTICS_SQL_TOOLS_DIR to external Playwright/PGlite installs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { createTestDb, installWatchMigrations, rpcRunner } from './watch-share-test-db.mjs';

const require = createRequire(path.resolve(process.env.POLL_SHARE_TOOLS_DIR || '/tmp/dekho-share-test', 'package.json'));
const { chromium } = require('playwright');
const local = 'http://127.0.0.1:3931', site = 'https://watch-app.invalid', backend = 'https://watch-share.invalid';
const screenshots = process.env.WATCH_SHARE_SCREENSHOTS || 'docs/share-a-watch';
const db = await createTestDb(), rpc = rpcRunner(db);
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port','3931'], { stdio:'inherit' });
const telemetry = [], errors = [];
let browser;
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(local)).ok) break; } catch { /* starting */ }
    if (i === 60 || app.exitCode !== null) throw new Error('App did not start');
    await delay(1000);
  }
  await mkdir(screenshots,{recursive:true});
  browser = await chromium.launch({ headless:true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {}), args:['--no-sandbox','--disable-dev-shm-usage'] });
  async function context(onboarded = false) {
    const ctx = await browser.newContext({ viewport:{width:390,height:844}, isMobile:true,hasTouch:true,reducedMotion:'reduce' });
    await ctx.route(site+'/**',async route => {
      const url = new URL(route.request().url());
      const response = await route.fetch({url:local+url.pathname+url.search});
      await route.fulfill({response});
    });
    await ctx.route(backend+'/**',async route => {
      const req = route.request(), method = new URL(req.url()).pathname.split('/').pop();
      const headers = {'access-control-allow-origin':site,'access-control-allow-headers':req.headers()['access-control-request-headers'] || '*','access-control-allow-methods':'POST, GET, OPTIONS','content-type':'application/json'};
      if (req.method() === 'OPTIONS') return route.fulfill({status:204,headers});
      if (req.method() !== 'POST') return route.fulfill({status:404,headers,body:'{}'});
      const args = req.postDataJSON() || {};
      if (method === 'record_analytics_event') telemetry.push({args,headers:req.headers()});
      try {
        const value = await rpc(method,args,req.headers()['x-dekho-device']);
        return route.fulfill({headers,body:JSON.stringify(value)});
      } catch (error) {
        return route.fulfill({status:error.code === '42883' ? 404 : 400,headers,body:JSON.stringify({code:error.code === '42883' ? 'PGRST202' : error.code || 'P0001',message:error.message})});
      }
    });
    await ctx.route('https://wa.me/**', route => route.fulfill({body:'WhatsApp handoff received'}));
    // Supabase Realtime is not used by watch shares. Do not connect the poll subscriptions externally.
    await ctx.routeWebSocket(/wss:\/\/watch-share\.invalid\//, ws => ws.close());
    await ctx.addInitScript(({ onboarded }) => {
      if (onboarded && !localStorage.getItem('dekho-prototype-v0')) {
        localStorage.setItem('dekho-prototype-v0',JSON.stringify({state:{prefs:{name:'Test Sender',avatarId:'lagoon',services:['netflix','prime-video'],languages:['English'],freeOnly:false},onboardingComplete:true,shortlist:['panchayat','vikram'],watchlist:[],recentSearches:[],personalRatings:{}},version:0}));
        localStorage.setItem('dekho-splash-seen','1');
      }
      window.copiedLinks=[];
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text => window.copiedLinks.push(text)}});
    },{onboarded});
    return ctx;
  }
  const shot = (page,file) => page.screenshot({path:path.join(screenshots,file),type:'jpeg',quality:86,animations:'disabled',fullPage:!['01-home.jpg','06-title-entry.jpg'].includes(file)});
  const ctx = await context(true), sender = await ctx.newPage();
  sender.on('pageerror',error => errors.push(error.message));
  // Existing poll before new SQL: real prior RPC in the isolated database.
  await sender.goto(site+'/poll/new?tester=WATCH-TEST');
  await sender.getByRole('button',{name:'Create poll',exact:true}).click();
  await sender.getByRole('heading',{name:'Poll ready'}).waitFor();
  await sender.goto(site);
  const cta = sender.getByRole('link',{name:'Watched something? Tell a friend',exact:true});
  await cta.waitFor();
  await shot(sender,'01-home.jpg');
  await cta.click();
  await sender.getByRole('heading',{name:'Tell a friend about something you watched'}).waitFor();
  await sender.locator('#watch-title-search').fill('Panchayat');
  await sender.getByRole('button',{name:/Panchayat.*2020/}).click();
  const loved = sender.getByRole('radio',{name:'Loved it'});
  await loved.locator('..').click();
  await loved.focus();
  await loved.press('ArrowRight');
  assert.equal(await sender.getByRole('radio',{name:'Liked it'}).isChecked(),true);
  await sender.getByRole('radio',{name:'Liked it'}).press('ArrowLeft');
  assert.equal(await loved.isChecked(),true);
  assert.ok((await loved.locator('..').boundingBox()).height>=44);
  await sender.locator('#watch-take').fill('Warm, funny and worth your time');
  await sender.locator('#watch-sender').fill('Amit');
  assert.equal(await sender.locator('#watch-take').getAttribute('maxlength'),'80');
  await shot(sender,'02-create-known.jpg');
  const create = sender.getByRole('button',{name:'Create share link'});
  await create.click(); // RPC intentionally absent
  await sender.getByRole('alert').filter({hasText:'Watch sharing isn’t ready yet'}).waitFor();
  assert.equal(await sender.locator('#watch-take').inputValue(),'Warm, funny and worth your time');
  assert.equal(await sender.locator('#watch-sender').inputValue(),'Amit');
  await installWatchMigrations(db);
  await create.click();
  await sender.waitForURL(/\/share\/[0-9a-f-]{36}$/);
  await sender.getByText('Your link is ready',{exact:true}).waitFor();
  const link=sender.url();
  assert.match(link,/^https:\/\/watch-app\.invalid\/share\/[0-9a-f-]{36}$/);
  assert.doesNotMatch(link,/Amit|Panchayat|Warm|\?/);
  assert.equal(await sender.locator('.poll-voting-link').textContent(),link);
  await sender.getByRole('button',{name:'Copy link',exact:true}).click();
  await sender.getByRole('status').filter({hasText:'Copied!'}).waitFor();
  assert.deepEqual(await sender.evaluate(()=>window.copiedLinks),[link]);
  const [popup] = await Promise.all([sender.waitForEvent('popup'),sender.getByRole('link',{name:'Send to WhatsApp',exact:true}).click()]);
  await popup.waitForLoadState();
  assert.equal(new URL(popup.url()).searchParams.get('text'),'Amit loved Panchayat. Warm, funny and worth your time. '+link);
  await popup.close();
  await sender.getByText('Your link is ready',{exact:true}).scrollIntoViewIfNeeded();
  await shot(sender,'03-link-ready.jpg');

  for (const reply of ["I'll watch it","Seen it","Not for me"]) {
    const friendCtx=await context(), friend=await friendCtx.newPage();
    friend.on('pageerror',error=>errors.push(error.message));
    await friend.goto(link);
    await friend.getByRole('heading',{name:'Panchayat',exact:true}).waitFor();
    assert.equal(await friend.getByText('Amit watched this',{exact:true}).count(),1);
    assert.equal(await friend.getByText('Loved it',{exact:true}).count(),1);
    assert.equal(await friend.getByText('Warm, funny and worth your time',{exact:true}).count(),1);
    assert.equal(await friend.locator('.watch-provider').filter({hasText:'Prime Video'}).count(),1);
    assert.equal(await friend.getByRole('heading',{name:'Friends’ replies'}).count(),0);
    if (reply==="I'll watch it") await shot(friend,'04-friend-page.jpg');
    await friend.getByRole('button',{name:reply,exact:true}).click();
    await friend.getByRole('status').filter({hasText:'Reply sent. Thanks!'}).waitFor();
    assert.equal(await friend.getByRole('button',{name:reply,exact:true}).getAttribute('aria-pressed'),'true');
    await friend.reload();
    await friend.getByRole('status').filter({hasText:'Reply sent. Thanks!'}).waitFor();
    assert.equal(await friend.getByRole('button',{name:reply,exact:true}).getAttribute('aria-pressed'),'true');
    await friendCtx.close();
  }
  await sender.getByRole('button',{name:'Refresh replies'}).click();
  await sender.waitForFunction(()=>[...document.querySelectorAll('.watch-counts strong')].map(x=>x.textContent).join(',')==='1,1,1');
  await sender.getByRole('heading',{name:'Friends’ replies'}).scrollIntoViewIfNeeded();
  await shot(sender,'05-sender-replies.jpg');
  await sender.reload();
  await sender.waitForFunction(()=>[...document.querySelectorAll('.watch-counts strong')].map(x=>x.textContent).join(',')==='1,1,1');

  // Title detail entry retains chosen rating, but does not silently publish the personal take.
  await sender.goto(site+'/t/panchayat');
  await sender.getByRole('button',{name:'Liked it',exact:true}).click();
  const titleCta=sender.getByRole('link',{name:'Tell a friend',exact:true});
  await titleCta.scrollIntoViewIfNeeded();
  await shot(sender,'06-title-entry.jpg');
  await titleCta.click();
  await sender.getByRole('radio',{name:'Liked it'}).waitFor();
  assert.equal(await sender.getByRole('radio',{name:'Liked it'}).isChecked(),true);
  assert.equal(await sender.locator('#watch-take').inputValue(),'');
  // Unknown title, optional name and take. Use the public CTA from a non-onboarded browser.
  const unknownCtx=await context(), unknown=await unknownCtx.newPage();
  unknown.on('pageerror',error=>errors.push(error.message));
  await unknown.goto(link);
  await unknown.getByRole('link',{name:'Tell a friend about something you watched',exact:true}).click();
  await unknown.locator('#watch-title-search').fill('The Unlisted Film');
  await unknown.getByRole('button',{name:/Use “The Unlisted Film” as typed/}).click();
  await unknown.getByRole('radio',{name:'Skip it'}).locator('..').click();
  assert.equal(await unknown.locator('#watch-sender').inputValue(),'');
  await unknown.getByRole('button',{name:'Create share link'}).click();
  await unknown.waitForURL(/\/share\/[0-9a-f-]{36}$/);
  await unknown.getByText('Your link is ready',{exact:true}).waitFor();
  const unknownLink=unknown.url();
  assert.equal(new URL(await unknown.getByRole('link',{name:'Send to WhatsApp'}).getAttribute('href')).searchParams.get('text'),'I would skip The Unlisted Film. '+unknownLink);
  const publicCtx=await context(), publicPage=await publicCtx.newPage();
  await publicPage.goto(unknownLink);
  await publicPage.getByRole('heading',{name:'The Unlisted Film',exact:true}).waitFor();
  assert.equal(await publicPage.getByText('A friend watched this',{exact:true}).count(),1);
  assert.equal(await publicPage.getByText('Skip it',{exact:true}).count(),1);
  assert.equal(await publicPage.getByText('We don’t have where-to-watch details for this title.',{exact:true}).count(),1);
  assert.equal(await publicPage.locator('.watch-provider').count(),0);
  assert.equal(await publicPage.locator('blockquote').count(),0);
  await shot(publicPage,'07-unknown-title.jpg');
  if (process.env.EXPECT_ANALYTICS !== '0') {
    for (const event of ['share_create','share_send','share_open','share_reply']) assert.ok(telemetry.some(row=>row.args.p_event===event),event+' missing');
    for (const row of telemetry) {
      assert.equal(row.headers['x-dekho-device'],undefined);
      assert.doesNotMatch(JSON.stringify(row.args),/Amit|Warm, funny|The Unlisted Film|Test Sender/);
    }
    assert.ok(telemetry.some(row=>row.args.p_event==='share_create'&&row.args.p_title_id===null));
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: real disposable SQL RPCs, poll before migration, preserved share form on missing RPC, known/manual titles, copy and exact WhatsApp, all three friend replies, sender counts and reload, title rating entry, no signup, unknown availability and optional fields, screenshots, no page errors.');
} finally {
  await browser?.close();
  app.kill('SIGTERM');
  await db.close();
}
