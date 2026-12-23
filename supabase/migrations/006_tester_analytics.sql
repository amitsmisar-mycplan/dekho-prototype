-- Run once as postgres in the Supabase SQL editor. Independent of the poll RPCs.
begin;

create role dekho_analytics_api nologin noinherit nobypassrls;
grant dekho_analytics_api to postgres;
grant usage on schema public to dekho_analytics_api;

create table public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  event text not null check (event in ('app_open','search','shortlist_add','poll_create','poll_share','poll_open','vote_cast','result_view','watch_click')),
  poll_id text check (poll_id ~ '^[A-Za-z0-9_-]{8}$'),
  title_id text check (title_id ~ '^[a-z0-9-]{1,100}$'),
  purpose text check (purpose in ('solo','together')),
  share_method text check (share_method in ('copy','whatsapp','result-files','result-whatsapp')),
  tester_tag text check (tester_tag ~ '^[a-z0-9-]{1,40}$'),
  session_id uuid not null check (session_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  return_visit boolean not null,
  created_at timestamptz not null default now(),
  check (case when event in ('poll_create','poll_share','poll_open','vote_cast','result_view') then poll_id is not null
              when event = 'watch_click' then true else poll_id is null end),
  check ((event in ('shortlist_add','vote_cast','watch_click')) = (title_id is not null)),
  check ((event = 'poll_create') = (purpose is not null)),
  check ((event = 'poll_share') = (share_method is not null))
);

alter table public.analytics_events enable row level security;
revoke all on public.analytics_events from public, anon, authenticated, service_role;
grant insert on public.analytics_events to dekho_analytics_api;
-- Only the non-login function owner may read rows for the rate limit.
grant select (session_id, created_at) on public.analytics_events to dekho_analytics_api;
create policy analytics_insert on public.analytics_events for insert to dekho_analytics_api with check (true);
create policy analytics_rate_limit on public.analytics_events for select to dekho_analytics_api using (true);
create index analytics_session_time on public.analytics_events (session_id, created_at);
create index analytics_poll_event on public.analytics_events (poll_id, event) where poll_id is not null;
create index analytics_tester_event on public.analytics_events (tester_tag, event, session_id);

create function public.record_analytics_event(
  p_event text, p_poll_id text, p_title_id text, p_purpose text,
  p_share_method text, p_tester_tag text, p_session_id uuid, p_return_visit boolean
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  -- Bound every text parameter before pattern matching; reject rather than truncate.
  if p_event is null or char_length(p_event) > 20
     or char_length(p_poll_id) > 8 or char_length(p_title_id) > 100
     or char_length(p_purpose) > 8 or char_length(p_share_method) > 16
     or char_length(p_tester_tag) > 40
     or p_session_id is null or p_return_visit is null then
    raise exception 'Invalid analytics event' using errcode = '22023';
  end if;
  if p_event not in ('app_open','search','shortlist_add','poll_create','poll_share','poll_open','vote_cast','result_view','watch_click')
     or (p_poll_id is not null and p_poll_id !~ '^[A-Za-z0-9_-]{8}$')
     or (p_title_id is not null and p_title_id !~ '^[a-z0-9-]{1,100}$')
     or (p_purpose is not null and p_purpose not in ('solo','together'))
     or (p_share_method is not null and p_share_method not in ('copy','whatsapp','result-files','result-whatsapp'))
     or (p_tester_tag is not null and p_tester_tag !~ '^[a-z0-9-]{1,40}$')
     or p_session_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     or (p_event in ('poll_create','poll_share','poll_open','vote_cast','result_view') and p_poll_id is null)
     or (p_event not in ('poll_create','poll_share','poll_open','vote_cast','result_view','watch_click') and p_poll_id is not null)
     or ((p_event in ('shortlist_add','vote_cast','watch_click')) <> (p_title_id is not null))
     or ((p_event = 'poll_create') <> (p_purpose is not null))
     or ((p_event = 'poll_share') <> (p_share_method is not null)) then
    raise exception 'Invalid analytics event' using errcode = '22023';
  end if;

  -- Serialize concurrent writes for the same random session; no private device ID.
  -- At most 120 accepted events in a rolling ten-minute window per session.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_session_id::text, 62006));
  if (select count(*) from public.analytics_events
      where session_id = p_session_id and created_at > now() - interval '10 minutes') >= 120 then
    return false;
  end if;
  insert into public.analytics_events(event,poll_id,title_id,purpose,share_method,tester_tag,session_id,return_visit)
  values(p_event,p_poll_id,p_title_id,p_purpose,p_share_method,p_tester_tag,p_session_id,p_return_visit);
  return true;
end $$;

grant create on schema public to dekho_analytics_api;
alter function public.record_analytics_event(text,text,text,text,text,text,uuid,boolean) owner to dekho_analytics_api;
revoke create on schema public from dekho_analytics_api;
revoke all on function public.record_analytics_event(text,text,text,text,text,text,uuid,boolean) from public, anon, authenticated, service_role;
grant execute on function public.record_analytics_event(text,text,text,text,text,text,uuid,boolean) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
