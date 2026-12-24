# Share a watch — Supabase rollout

No migration or write has been run against production. This is independent of polls; the existing poll creation, voting and result paths are unchanged. The previous analytics migration stays immutable.

## Exact Supabase steps

1. Open the Supabase project already used by the app (the one matching the Vercel project's existing `NEXT_PUBLIC_SUPABASE_URL`). Use **SQL Editor → New query** as the default `postgres` role. No service-role key, new environment variable or Auth setting is required.
2. Confirm the existing poll helper and analytics migration are installed:
   ```sql
   select
     to_regprocedure('public.poll_device_id()') is not null as poll_device_helper,
     to_regclass('public.analytics_events') is not null as analytics_table,
     to_regprocedure('public.record_analytics_event(text,text,text,text,text,text,uuid,boolean)') is not null as analytics_rpc;
   ```
   All three should be true. If only analytics is absent, run the unmodified [006_tester_analytics.sql](../supabase/migrations/006_tester_analytics.sql) once first. If the poll helper is absent, stop and identify the correct project; do not recreate or replace the poll schema.
3. Copy the **entire** [007_watch_shares.sql](../supabase/migrations/007_watch_shares.sql) into a new SQL Editor query and click **Run** once. It creates two new RLS-protected tables, two indexes, a restricted non-login role and three RPCs. No poll tables or poll RPC definitions are altered.
4. Copy the **entire** [008_watch_share_analytics.sql](../supabase/migrations/008_watch_share_analytics.sql) into a separate new query and click **Run** once. It extends the existing analytics checks and replaces the analytics RPC in place; original grants, policies, rate limit and recorded rows are preserved. Do not rerun 006 on a migrated project.
5. Run this read-only verification query:
   ```sql
   select
     (select relrowsecurity from pg_class where oid='public.watch_shares'::regclass) as share_rls,
     (select relrowsecurity from pg_class where oid='public.watch_share_replies'::regclass) as reply_rls,
     has_table_privilege('anon','public.watch_shares','select') as anon_direct_read,
     has_table_privilege('authenticated','public.watch_share_replies','select') as auth_direct_read,
     has_table_privilege('anon','public.watch_share_replies','insert') as anon_direct_reply,
     has_function_privilege('anon','public.create_watch_share(text,text,text,text,text)','execute') as can_create,
     has_function_privilege('anon','public.read_watch_share(uuid)','execute') as can_read_link,
     has_function_privilege('anon','public.reply_watch_share(uuid,text)','execute') as can_reply;
   ```
   Expected: true, true, false, false, false, true, true, true. Both migrations send a PostgREST schema-cache reload notification.
6. Replace the saved **Tester funnel** SQL with [docs/analytics/tester-funnel.sql](analytics/tester-funnel.sql). The four new columns count distinct tester sessions creating, sending, opening, and replying to a watch share.
7. Merge/deploy after review. If the code is deployed before the migrations, the existing app and polls keep working; creating or reading a watch share shows a retryable setup message without generating a broken link. Missing analytics events never block the UI.

## Try it

- Home → **Watched something? Tell a friend**; search for a catalogue title or explicitly choose a typed title. Select Loved it, Liked it or Skip it. First name and single-line take are optional (40 and 80-character limits). The title text limit is 160 characters. Create the link; use **Send to WhatsApp** or **Copy link**.
- A title page → **Seen it?** → select a rating → **Tell a friend**. Rating and title are preselected, but the private personal take/name are not silently carried into a public share.
- Open the random `/share/<uuid>` link in a separate browser/device. No signup, no onboarding. Choose a reply. Re-open the same link on the sender's original device: reply totals refresh every ten seconds while visible, on focus, and on manual Refresh replies. One anonymous, final reply per device, with an idempotent same-choice retry. After the reply is saved, friends can optionally tap **Tell [name] on WhatsApp** (or **Tell them on WhatsApp**) to open the ready-to-send reply message, choose a chat and send it themselves.
- A custom title has no availability links and explicitly says where-to-watch details are unknown. A known title uses only the existing catalogue offers; current catalogue availability may change. No provider or title is invented.

## Privacy and limitations

The random UUID is the only content in the public link. Name and take are intentionally public to anyone with that link and are used in the WhatsApp message, not embedded in the share-page URL. No indexing; no referrer on outgoing links. Social previews are generated from the title and rating only, with existing catalogue artwork for a known title (a text-only card for a manual title); the sender's name and take are excluded from preview metadata and images. The private browser UUID is sent only in the existing RPC device header, never in the public page's response or analytics. Only the original device sees anonymous totals; clearing site data or using another device loses that sender view. Friends see their own reply, never identities or other replies. The database is not a searchable public list. Direct API table access is revoked; the limited role remains subject to RLS.

Limits: 20 shares and 60 replies per device in a rolling 24 hours, serialized by advisory locks. UUID device capabilities can be rotated by clearing storage, so this is a basic quota rather than authenticated identity or bot protection. No local fallback fabricates a public link while Supabase is missing. WhatsApp handoff opens the real share URL in the browser; message delivery itself is not measured. Analytics send is counted on copy success or WhatsApp tap, share_open on successful non-sender page read, share_reply on successful reply; custom titles, names, takes, reply choices and private IDs never enter telemetry. Existing production-only analytics gates remain in place.

## Isolated verification

```sh
npm run lint
npm run typecheck
npm test
npm run build
# Disposable SQL (external tools, never connects to production):
npm install --prefix /tmp/dekho-analytics-sql @electric-sql/pglite
ANALYTICS_SQL_TOOLS_DIR=/tmp/dekho-analytics-sql node scripts/verify-watch-shares-sql.mjs
# Disposable browser build, actual migrations executed in in-memory PGlite via intercepted RPC requests:
npm install --prefix /tmp/dekho-share-test playwright
VERCEL_ENV=production NEXT_PUBLIC_SITE_URL=https://watch-app.invalid NEXT_PUBLIC_SUPABASE_URL=https://watch-share.invalid NEXT_PUBLIC_SUPABASE_ANON_KEY=test-public-key npm run build
ANALYTICS_SQL_TOOLS_DIR=/tmp/dekho-analytics-sql POLL_SHARE_TOOLS_DIR=/tmp/dekho-share-test node scripts/verify-watch-shares-browser.mjs
```

[Screenshots](share-a-watch/) use fictional test content and a disposable local database. No production data was used.
