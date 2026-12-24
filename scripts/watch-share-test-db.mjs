// Disposable test helper (external PGlite, no live connection). Simulate only Supabase's
// roles/default privileges and a no-op Realtime transport; use the actual migrations/RPCs.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(path.resolve(process.env.ANALYTICS_SQL_TOOLS_DIR || '/tmp/dekho-analytics-sql', 'package.json'));
const { PGlite } = require('@electric-sql/pglite');
export const sql = (file) => readFile(new URL('../' + file, import.meta.url), 'utf8');
export async function createTestDb() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    create schema realtime;
    create function realtime.send(jsonb,text,text,boolean) returns void language plpgsql as $$begin return; end$$;`);
  for (const file of ['001_polls.sql','002_groups.sql','002_my_polls.sql','003_watch_checkins.sql','005_availability_guard.sql','005_availability_reports.sql','006_tester_analytics.sql']) {
    await db.exec(await sql('supabase/migrations/' + file));
  }
  return db;
}
export async function installWatchMigrations(db) {
  await db.exec(await sql('supabase/migrations/007_watch_shares.sql'));
  await db.exec(await sql('supabase/migrations/008_watch_share_analytics.sql'));
}
const signatures = {
  create_watch_share: ['p_title_id','p_title','p_rating','p_take','p_name'],
  read_watch_share: ['p_id'],
  reply_watch_share: ['p_id','p_reply'],
  record_analytics_event: ['p_event','p_poll_id','p_title_id','p_purpose','p_share_method','p_tester_tag','p_session_id','p_return_visit'],
  create_poll: ['p_id','p_name','p_note','p_creator_name','p_title_ids','p_deadline','p_group_name'],
  read_poll: ['p_id'],
  poll_group_rating: ['p_title_id'],
  my_polls: [],
  my_checkin_polls: [],
};
export function rpcRunner(db) {
  let queue = Promise.resolve();
  return (name, args = {}, device = null, role = 'anon') => {
    const columns = signatures[name];
    if (!columns || !['anon','authenticated','service_role'].includes(role)) throw new Error('Unsupported test RPC');
    const execute = async () => {
      await db.exec('set role ' + role);
      try {
        await db.query("select set_config('request.headers',$1,false)", [JSON.stringify(device ? { 'x-dekho-device': device } : {})]);
        const params = columns.map((_, i) => '$' + (i + 1)).join(',');
        const result = await db.query(`select public.${name}(${params}) as result`, columns.map(key => args[key] ?? null));
        return result.rows[0].result;
      } finally { await db.exec('reset role'); }
    };
    const result = queue.then(execute);
    queue = result.then(() => {}, () => {});
    return result;
  };
}
