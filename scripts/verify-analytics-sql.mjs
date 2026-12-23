// Optional isolated SQL check; never connects to Supabase or any external database.
// Install @electric-sql/pglite outside the repo and set ANALYTICS_SQL_TOOLS_DIR to that folder.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(path.resolve(process.env.ANALYTICS_SQL_TOOLS_DIR || '/tmp/dekho-analytics-sql', 'package.json'));
const { PGlite } = require('@electric-sql/pglite');
const db = new PGlite();
const session = 'c5862af0-548a-4e68-93e5-552ef9f264a8';
const otherSession = 'b254fa7b-5fea-4725-9d99-a95c6b994efc';
const fn = 'select public.record_analytics_event($1,$2,$3,$4,$5,$6,$7,$8) as accepted';
const send = async (args = ['app_open', null, null, null, null, 'round-1', session, false]) =>
  (await db.query(fn, args)).rows[0].accepted;
const sql = (file) => readFile(new URL('../' + file, import.meta.url), 'utf8');
try {
  await db.exec('create role anon; create role authenticated; create role service_role;');
  // Model Supabase's default public API table/function privileges.
  await db.exec('alter default privileges in schema public grant all on tables to anon, authenticated, service_role;');
  await db.exec('alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;');
  await assert.rejects(send(), /does not exist/);
  await db.exec(await sql('supabase/migrations/006_tester_analytics.sql'));
  const checks = await db.query(`select
    (select relrowsecurity from pg_class where oid = 'public.analytics_events'::regclass) as rls,
    has_table_privilege('anon','public.analytics_events','select') as anon_read,
    has_table_privilege('authenticated','public.analytics_events','select') as auth_read,
    has_table_privilege('anon','public.analytics_events','insert') as anon_insert,
    has_table_privilege('dekho_analytics_api','public.analytics_events','update') as role_update,
    has_table_privilege('dekho_analytics_api','public.analytics_events','delete') as role_delete,
    has_function_privilege('anon','public.record_analytics_event(text,text,text,text,text,text,uuid,boolean)','execute') as anon_rpc`);
  assert.deepEqual(checks.rows[0], { rls: true, anon_read: false, auth_read: false, anon_insert: false, role_update: false, role_delete: false, anon_rpc: true });
  await db.exec('set role anon');
  assert.equal(await send(), true);
  assert.equal(await send(['poll_create','Ab1def_-',null,'solo',null,'round-1',session,false]), true);
  assert.equal(await send(['poll_create','Ab2def_-',null,'together',null,'round-1',session,false]), true);
  assert.equal(await send(['vote_cast','Ab1def_-','vikram',null,null,null,otherSession,false]), true);
  assert.equal(await send(['poll_share','Ab1def_-',null,null,'whatsapp','round-1',session,false]), true);
  assert.equal(await send(['watch_click',null,'vikram',null,null,'round-1',session,true]), true);
  await assert.rejects(db.query('select * from public.analytics_events'), /permission denied/);
  await assert.rejects(db.exec("insert into public.analytics_events(event,session_id,return_visit) values ('search','" + session + "',false)"), /permission denied/);
  await assert.rejects(db.exec('delete from public.analytics_events'), /permission denied/);
  for (const invalid of [
    ['search',null,null,null,null,'a'.repeat(41),session,false],
    ['search',null,null,null,null,'UPPER',session,false],
    ['search',null,null,null,null,'a\n',session,false],
    ['search',null,null,'solo',null,null,session,false],
    ['poll_create','too-short',null,'solo',null,null,session,false],
    ['poll_create','Ab1def_-',null,null,null,null,session,false],
    ['poll_share','Ab1def_-',null,null,'invalid',null,session,false],
    ['vote_cast','Ab1def_-','x'.repeat(101),null,null,null,session,false],
    ['title_view',null,null,null,null,null,session,false],
    ['search',null,null,null,null,null,'00000000-0000-0000-0000-000000000000',false],
    ['search',null,null,null,null,null,session,null],
  ]) await assert.rejects(send(invalid), /Invalid analytics event/);
  // Five valid events already exist for the first session.
  for (let i = 5; i < 120; i++) assert.equal(await send(), true);
  assert.equal(await send(), false);
  assert.equal(await send(['app_open',null,null,null,null,null,otherSession,true]), true);
  await db.exec('reset role; set role authenticated;');
  await assert.rejects(db.query('select * from public.analytics_events'), /permission denied/);
  await db.exec('reset role');
  // As database admin only: simulate the passage of time and confirm rolling-window recovery.
  await db.exec("update public.analytics_events set created_at = now() - interval '11 minutes'");
  await db.exec('set role anon');
  assert.equal(await send(), true);
  await db.exec('reset role');
  const funnel = await db.query(await sql('docs/analytics/tester-funnel.sql'));
  assert.ok(funnel.rows.some(row => row.tester_tag === 'round-1' && Number(row.created) === 1));
  const purposes = await db.query(await sql('docs/analytics/poll-purpose-votes.sql'));
  assert.deepEqual(purposes.rows.map(row => [row.purpose, Number(row.polls_created), Number(row.polls_with_votes), Number(row.vote_events_received)]), [['solo', 1, 1, 1], ['together', 1, 0, 0]]);
  console.log('PASS: fresh migration, RLS, anonymous RPC, direct read/write denied, validation, rolling session rate limit, both saved queries.');
} finally { await db.close(); }
