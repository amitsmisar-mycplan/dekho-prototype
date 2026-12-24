// Run with ANALYTICS_SQL_TOOLS_DIR pointing to an external @electric-sql/pglite install.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createTestDb, installWatchMigrations, rpcRunner, sql } from './watch-share-test-db.mjs';

const db = await createTestDb(), rpc = rpcRunner(db);
const sender = randomUUID(), friend1 = randomUUID(), friend2 = randomUUID(), friend3 = randomUUID();
const input = { p_title_id: 'panchayat', p_title: 'Panchayat', p_rating: 'loved', p_take: 'A lovely watch', p_name: 'Amit' };
const analytics = { p_event:'app_open',p_poll_id:null,p_title_id:null,p_purpose:null,p_share_method:null,p_tester_tag:'watch-test',p_session_id:randomUUID(),p_return_visit:false };
try {
  // Existing poll and analytics work before watch migrations.
  const poll = await rpc('create_poll', { p_id:'Ab1def_-',p_name:'Help me pick what to watch',p_note:'',p_creator_name:'Amit',p_title_ids:['panchayat','vikram'],p_deadline:new Date(Date.now()+3600000).toISOString(),p_group_name:'' }, sender);
  assert.equal(poll.id,'Ab1def_-');
  assert.equal(await rpc('record_analytics_event',analytics),true);
  await assert.rejects(rpc('create_watch_share', input, sender), /does not exist/);
  await assert.rejects(rpc('record_analytics_event',{...analytics,p_event:'share_create'}), /Invalid analytics/);
  await installWatchMigrations(db);
  assert.equal((await rpc('read_poll',{p_id:poll.id}, sender)).id,poll.id);
  const perms = await db.query(`select
    (select relrowsecurity from pg_class where oid='public.watch_shares'::regclass) as share_rls,
    (select relrowsecurity from pg_class where oid='public.watch_share_replies'::regclass) as reply_rls,
    has_table_privilege('anon','public.watch_shares','select') as anon_read,
    has_table_privilege('authenticated','public.watch_share_replies','select') as authenticated_read,
    has_table_privilege('anon','public.watch_share_replies','insert') as anon_insert,
    has_table_privilege('service_role','public.watch_shares','select') as service_read,
    (select rolbypassrls or rolcanlogin from pg_roles where rolname='dekho_watch_share_api') as elevated,
    has_function_privilege('anon','public.create_watch_share(text,text,text,text,text)','execute') as create_rpc`);
  assert.deepEqual(perms.rows[0], { share_rls:true, reply_rls:true, anon_read:false, authenticated_read:false, anon_insert:false, service_read:false, elevated:false, create_rpc:true });
  await db.exec('set role anon');
  await assert.rejects(db.query('select * from public.watch_shares'), /permission denied/);
  await assert.rejects(db.query('select * from public.watch_share_replies'), /permission denied/);
  await db.exec('reset role');
  const made = await rpc('create_watch_share',input,sender);
  assert.match(made.id,/^[0-9a-f-]{36}$/);
  assert.deepEqual(made.replies,{will_watch:0,seen:0,not_for_me:0});
  assert.equal(made.isSender,true);
  assert.doesNotMatch(JSON.stringify(made),new RegExp(sender));
  const unknown = await rpc('create_watch_share',{...input,p_title_id:null,p_title:'Unlisted movie',p_rating:'skip',p_name:'',p_take:''},sender);
  assert.deepEqual([unknown.titleId,unknown.title,unknown.name,unknown.take],[null,'Unlisted movie','','']);
  const publicRead = await rpc('read_watch_share',{p_id:made.id});
  assert.equal(publicRead.isSender,false); assert.equal(publicRead.replies,null); assert.equal(publicRead.myReply,null);
  assert.equal(await rpc('read_watch_share',{p_id:randomUUID()},friend1),null);
  for (const [device,reply] of [[friend1,'will_watch'],[friend2,'seen'],[friend3,'not_for_me']]) {
    const row=await rpc('reply_watch_share',{p_id:made.id,p_reply:reply},device);
    assert.equal(row.myReply,reply); assert.equal(row.replies,null);
    assert.equal((await rpc('read_watch_share',{p_id:made.id},device)).myReply,reply);
    assert.equal((await rpc('reply_watch_share',{p_id:made.id,p_reply:reply},device)).myReply,reply);
  }
  assert.deepEqual((await rpc('read_watch_share',{p_id:made.id},sender)).replies,{will_watch:1,seen:1,not_for_me:1});
  await assert.rejects(rpc('reply_watch_share',{p_id:made.id,p_reply:'seen'},friend1),/Already replied/);
  await assert.rejects(rpc('reply_watch_share',{p_id:made.id,p_reply:'seen'},sender),/Invalid watch reply/);
  await assert.rejects(rpc('reply_watch_share',{p_id:made.id,p_reply:'seen'}),/Invalid watch reply/);
  await assert.rejects(rpc('reply_watch_share',{p_id:made.id,p_reply:'invalid'},friend1),/Invalid watch reply/);
  for (const changes of [{p_title:''},{p_title:'x'.repeat(161)},{p_take:'x'.repeat(81)},{p_take:'a\nline'},{p_name:'x'.repeat(41)},{p_title_id:'x/'.repeat(30)},{p_rating:'invalid'}]) {
    await assert.rejects(rpc('create_watch_share',{...input,...changes},sender),/Invalid watch share/);
  }
  await assert.rejects(rpc('create_watch_share',input),/Invalid watch share/);
  for (let i=2;i<20;i++) await rpc('create_watch_share',input,sender);
  await assert.rejects(rpc('create_watch_share',input,sender),/rate limit/);
  // Simulate the quota boundary with isolated fixture rows (no external data).
  const busy = randomUUID();
  await db.query("insert into public.watch_shares(sender_device_id,title,rating) select $1,'test','liked' from generate_series(1,60)",[sender]);
  await db.query("insert into public.watch_share_replies(share_id,responder_device_id,reply) select id,$1,'seen' from public.watch_shares where sender_device_id=$2 limit 60",[busy,sender]);
  const fresh = await rpc('create_watch_share',input,randomUUID());
  await assert.rejects(rpc('reply_watch_share',{p_id:fresh.id,p_reply:'seen'},busy),/rate limit/);
  for (const event of ['share_create','share_send','share_open','share_reply']) {
    assert.equal(await rpc('record_analytics_event',{...analytics,p_event:event,p_share_method:event==='share_send'?'whatsapp':null,p_title_id:event==='share_create'?'panchayat':null}),true);
  }
  await assert.rejects(rpc('record_analytics_event',{...analytics,p_event:'share_send',p_share_method:'result-files'}),/Invalid analytics/);
  await assert.rejects(rpc('record_analytics_event',{...analytics,p_event:'share_create',p_poll_id:'Ab1def_-'}),/Invalid analytics/);
  await assert.rejects(rpc('record_analytics_event',{...analytics,p_event:'share_reply',p_share_method:'copy'}),/Invalid analytics/);
  const funnel = (await db.query(await sql('docs/analytics/tester-funnel.sql'))).rows[0];
  assert.equal(Number(funnel.opened),1);
  for (const column of ['watch_share_created','watch_share_sent','watch_share_opened','watch_share_replied']) assert.equal(Number(funnel[column]),1);
  console.log('PASS: before/after migrations, prior poll and analytics rows, actual RLS/RPCs, anonymous reads, sender-only counts, all replies, optional/unknown title, input caps, idempotent replies, two rate limits, analytics funnel.');
} finally { await db.close(); }
