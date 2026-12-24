// Build first with:
// VERCEL_ENV=production NEXT_PUBLIC_SITE_URL=https://watch-reply.invalid \
// NEXT_PUBLIC_SUPABASE_URL=https://127.0.0.1:3932 NEXT_PUBLIC_SUPABASE_ANON_KEY=test-public-key npm run build
// Requires external Playwright and PGlite installs plus openssl. All traffic is local.
import assert from 'node:assert/strict';
import { createServer } from 'node:https';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { createTestDb, installWatchMigrations, rpcRunner } from './watch-share-test-db.mjs';

const require = createRequire(path.resolve(process.env.POLL_SHARE_TOOLS_DIR || '/tmp/dekho-share-test', 'package.json'));
const { chromium } = require('playwright');
const local = 'http://127.0.0.1:3931', site = 'https://watch-reply.invalid', backend = 'https://127.0.0.1:3932';
const screenshots = process.env.WATCH_REPLY_SCREENSHOTS || 'docs/share-reply-back';
const certDir = await mkdtemp(path.join(tmpdir(),'dekho-reply-tls-'));
const keyFile = path.join(certDir,'key.pem'), certFile = path.join(certDir,'cert.pem');
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',keyFile,'-out',certFile], {stdio:'ignore'});

const db = await createTestDb(), rpc = rpcRunner(db);
await installWatchMigrations(db);
const calls = [], errors = [];
const api = createServer({ key: await readFile(keyFile), cert: await readFile(certFile) }, async (req,res) => {
  const headers = {'Access-Control-Allow-Origin':site,'Access-Control-Allow-Headers':req.headers['access-control-request-headers'] || '*','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json'};
  if (req.method === 'OPTIONS') { res.writeHead(204,headers).end(); return; }
  if (req.method !== 'POST') { res.writeHead(404,headers).end('{}'); return; }
  const method = req.url.split('/').pop();
  try {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const args = JSON.parse(raw || '{}');
    calls.push({method,args,headers:req.headers});
    const value = await rpc(method,args,req.headers['x-dekho-device']);
    res.writeHead(200,headers).end(JSON.stringify(value));
  } catch (err) {
    res.writeHead(400,headers).end(JSON.stringify({code:err.code || 'P0001',message:err.message}));
  }
});
await new Promise((resolve,reject) => api.listen(3932,'127.0.0.1',resolve).once('error',reject));
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port','3931'], { stdio:'inherit', env:{...process.env,NODE_EXTRA_CA_CERTS:certFile} });
let browser;
try {
  for (let i=0;;i++) {
    try { if ((await fetch(local)).ok) break; } catch { /* starting */ }
    if (i===60 || app.exitCode!==null) throw new Error('App did not start');
    await delay(1000);
  }
  await mkdir(screenshots,{recursive:true});
  const device='a5862af0-548a-4e68-93e5-552ef9f264a8';
  const named=await rpc('create_watch_share',{p_title_id:'finding-her-edge',p_title:'Finding Her Edge',p_rating:'loved',p_take:'A fictional private take',p_name:'Amit'},device);
  const anonymous=await rpc('create_watch_share',{p_title_id:null,p_title:'The Unlisted Film',p_rating:'skip',p_take:'',p_name:''},device);
  const liked=await rpc('create_watch_share',{p_title_id:'finding-her-edge',p_title:'Finding Her Edge',p_rating:'liked',p_take:'Another private take',p_name:'Amit'},device);
  const url = id => '/share/'+id;
  const headers = {'User-Agent':'WhatsApp/2.26.1'};
  async function verifyPreview(share, expected) {
    const response=await fetch(local+url(share.id),{headers});
    assert.equal(response.status,200);
    const html=await response.text(), head=html.split('</head>')[0];
    assert.ok(head.includes(`property="og:title" content="${expected}"`),head.slice(-2000));
    assert.ok(head.includes(`name="twitter:title" content="${expected}"`));
    assert.ok(head.includes('name="robots" content="noindex, nofollow"'));
    assert.ok(head.includes(`property="og:image" content="${site}${url(share.id)}/opengraph-image"`));
    assert.doesNotMatch(html,/Amit|fictional private take|Another private take/);
    const image=await fetch(local+url(share.id)+'/opengraph-image',{headers});
    assert.equal(image.status,200); assert.match(image.headers.get('content-type'),/image\/png/);
    assert.equal(image.headers.get('x-robots-tag'),'noindex, nofollow');
    const bytes=Buffer.from(await image.arrayBuffer());
    assert.equal(bytes.readUInt32BE(16),1200); assert.equal(bytes.readUInt32BE(20),630);
    return bytes;
  }
  await writeFile(path.join(screenshots,'05-known-preview.png'),await verifyPreview(named,'Loved it: Finding Her Edge'));
  await verifyPreview(liked,'Liked it: Finding Her Edge');
  await writeFile(path.join(screenshots,'06-custom-preview.png'),await verifyPreview(anonymous,'Skip it: The Unlisted Film'));
  const missing='65862af0-548a-4e68-93e5-552ef9f264a8';
  const absent=await (await fetch(local+url(missing),{headers})).text();
  assert.ok(absent.includes('property="og:title" content="A watch from a friend"'));
  assert.ok(absent.includes('name="robots" content="noindex, nofollow"'));
  assert.doesNotMatch(absent,/property="og:image"/);
  assert.equal((await fetch(local+url(missing)+'/opengraph-image')).status,404);
  assert.ok(calls.filter(call=>call.method==='read_watch_share').every(call=>!call.headers['x-dekho-device']&&!call.headers.cookie));

  browser = await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {}),args:['--no-sandbox','--disable-dev-shm-usage']});
  async function context(sender=false) {
    const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',ignoreHTTPSErrors:true});
    await ctx.route(site+'/**',async route=>{const u=new URL(route.request().url());await route.fulfill({response:await route.fetch({url:local+u.pathname+u.search})});});
    await ctx.route(backend+'/**', async route=>route.fulfill({response:await route.fetch({ignoreHTTPSErrors:true})}));
    await ctx.route('https://wa.me/**',route=>route.fulfill({body:'WhatsApp handoff received'}));
    if (sender) await ctx.addInitScript(id=>localStorage.setItem('dekho-private-device-v1',id),device);
    return ctx;
  }
  async function friendReply(share,button,expected,filename) {
    const ctx=await context(), page=await ctx.newPage();
    page.on('pageerror',err=>errors.push(err.message));
    const link=site+url(share.id);
    await page.goto(link);
    await page.getByRole('heading',{name:share.title,exact:true}).waitFor();
    const label=share.name ? `Tell ${share.name} on WhatsApp` : 'Tell them on WhatsApp';
    const cta=page.getByRole('link',{name:label,exact:true});
    assert.equal(await cta.count(),0);
    await page.getByRole('button',{name:button,exact:true}).click();
    await page.getByRole('status').filter({hasText:'Reply sent. Thanks!'}).waitFor();
    await cta.waitFor();
    const href=await cta.getAttribute('href');
    assert.equal(new URL(href).origin,'https://wa.me');
    assert.equal(new URL(href).searchParams.get('text'),expected+' '+link);
    assert.ok((await cta.boundingBox()).height>=44);
    await page.reload();
    await cta.waitFor();
    assert.equal(await cta.getAttribute('href'),href);
    await page.screenshot({path:path.join(screenshots,filename),type:'jpeg',quality:86,fullPage:true,animations:'disabled'});
    const previous=calls.filter(c=>c.method==='record_analytics_event'&&c.args.p_event==='share_send').length;
    const [popup]=await Promise.all([page.waitForEvent('popup'),cta.click()]);
    await popup.waitForLoadState();
    assert.equal(popup.url(),new URL(href).href);
    await popup.close();
    for(let i=0;i<40&&calls.filter(c=>c.method==='record_analytics_event'&&c.args.p_event==='share_send').length===previous;i++) await delay(100);
    const events=calls.filter(c=>c.method==='record_analytics_event'&&c.args.p_event==='share_send');
    assert.equal(events.length,previous+1);
    const event=events.at(-1);
    assert.equal(event.args.p_share_method,'whatsapp');
    assert.equal(event.args.p_title_id,share.titleId);
    assert.equal(event.headers['x-dekho-device'],undefined);
    assert.doesNotMatch(JSON.stringify(event.args),/Amit|private take|The Unlisted Film/);
    await ctx.close();
  }
  await friendReply(named,"I'll watch it",'Adding Finding Her Edge to my list 🍿','01-will-watch.jpg');
  await friendReply(named,'Seen it',"I've seen Finding Her Edge too!",'02-seen.jpg');
  await friendReply(named,'Not for me',"Finding Her Edge isn't really my thing, but thanks!",'03-not-for-me.jpg');
  await friendReply(anonymous,"I'll watch it",'Adding The Unlisted Film to my list 🍿','04-unnamed.jpg');
  const senderCtx=await context(true), sender=await senderCtx.newPage();
  await sender.goto(site+url(named.id));
  await sender.getByText('Your link is ready',{exact:true}).waitFor();
  assert.equal(await sender.getByRole('link',{name:'Tell Amit on WhatsApp'}).count(),0);
  assert.equal(await sender.getByRole('link',{name:'Send to WhatsApp'}).count(),1);
  await sender.waitForFunction(()=>[...document.querySelectorAll('.watch-counts strong')].map(x=>x.textContent).join(',')==='1,1,1');
  assert.deepEqual(errors,[]);
  console.log('PASS: WhatsApp blocking HTML metadata (three ratings, no PII, noindex), actual PNG artwork and custom card, missing ID, reply links for all choices before tap and after reload, unnamed fallback, exact handoff, one analytics event per tap, sender unchanged.');
} finally {
  await browser?.close();
  app.kill('SIGTERM');
  await new Promise(resolve=>api.close(resolve));
  await db.close();
  await rm(certDir,{recursive:true,force:true});
}
