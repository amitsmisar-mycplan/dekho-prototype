# Tester analytics

## Activation (manual; no production writes by the coding agent)

1. Check that the Vercel Production environment has the existing public Supabase URL and anon/publishable key, and `NEXT_PUBLIC_SITE_URL` set to the canonical HTTPS production origin (not a preview URL). The build must receive Vercel's system `VERCEL_ENV=production` (enable automatic exposure of system environment variables in project settings if disabled). The app deliberately fails closed otherwise. No new secret or setting is required.
2. In the Supabase dashboard, select the same project used by the production app. Open **SQL Editor → New query**.
3. Copy the entire [006_tester_analytics.sql](../../supabase/migrations/006_tester_analytics.sql), including the transaction, paste and run once as the default `postgres` role. It creates a new table, indexes, restricted role, RLS policies and RPC only. It does not alter the poll tables or existing RPCs. Before this migration the analytics RPC is missing; failed analytics requests are ignored, so poll creation, sharing and voting continue.
4. In a new SQL Editor query, verify the schema and permissions (read-only):
   ```sql
   select relrowsecurity from pg_class
   where oid = 'public.analytics_events'::regclass;
   select
     has_table_privilege('anon','public.analytics_events','select') as anon_read,
     has_table_privilege('authenticated','public.analytics_events','select') as authenticated_read,
     has_table_privilege('anon','public.analytics_events','insert') as anon_direct_insert,
     has_function_privilege('anon',
       'public.record_analytics_event(text,text,text,text,text,text,uuid,boolean)',
       'execute') as anon_rpc;
   ```
   Expected: RLS true, three false table privileges, RPC true. Deploy the PR after review if not already deployed. Rebuild if public environment values changed.
5. After activation, send testers the canonical production URL with `?tester=round-1` (or a distinct pseudonymous tag per tester). Do not use names or emails as tags. The first valid tag persists in that origin's browser storage; later tags do not replace it. Any entry page works, including voter links (append `&tester=...` if a query is already present). Clearing browser site data resets attribution. Poll links are not modified to carry a creator's tag.

## Watch-share analytics upgrade

After applying 006, run [008_watch_share_analytics.sql](../../supabase/migrations/008_watch_share_analytics.sql) once as postgres. Do not rerun or replace the historical 006 file on production. The forward migration extends the event allowlist and validation without deleting rows or changing poll analytics. The four watch-share stages use only an optional known catalogue title ID, and copy/WhatsApp method for share_send; no share link ID, custom title, name, take, or reply choice is sent. Open counts successful recipient reads, not creator views or refreshes.

## Saved queries

Save each file as a named query in SQL Editor:
- [Tester funnel](tester-funnel.sql): distinct random tab sessions per event and later-day return sessions, grouped by tester tag. Stages are counts, not a sequential funnel. Untagged friends appear separately.
- [Solo vs together with votes received](poll-purpose-votes.sql): unique created polls, polls with at least one vote event, number of vote events and sum of distinct voter sessions per poll. A vote event is a successful title-level rating (including changes), not a count of unique people. Polls created before tracking aren't attributed to a purpose.

## Privacy and limitations

Only the thirteen allowlisted events, validated identifiers, purpose, share method, tag, random tab-session UUID and later-day boolean are sent. No names, notes, search text, private device ID, cookies or page referrer. The server supplies created_at. First visit day and tag are kept in localStorage; the random UUID and open marker are in sessionStorage. Days use UTC, and app_open is recorded once per session/day/tag (including if a previously untagged session receives its first valid tag). Browser storage restrictions or network/API failures can cause missing events. The canonical production HTTPS origin and production Vercel build are both required; previews, local builds, tests and demo-query pages send nothing. Non-allowlisted events remain local diagnostics only. The analytics RPC is anonymous and has no public read path; it permits up to 120 events per random session per rolling ten minutes. Session IDs and tester tags are client-supplied, so they are not authenticated identities and the limit is not bot protection.

## Local verification

Run the normal lint, typecheck, test and build commands. For a disposable SQL verification, install PGlite outside the repo and execute:
```sh
npm install --prefix /tmp/dekho-analytics-sql @electric-sql/pglite
node scripts/verify-analytics-sql.mjs
```
This uses an in-memory database, simulates Supabase's public roles/default grants and checks the migration, rate limit and saved queries. It never connects to a live database.
