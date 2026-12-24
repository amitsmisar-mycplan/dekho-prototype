-- Run after 006_tester_analytics.sql (also on already-migrated projects).
-- Existing rows, role, grants, indexes and poll semantics remain unchanged.
begin;
alter table public.analytics_events
  drop constraint analytics_events_event_check,
  drop constraint analytics_events_check1,
  drop constraint analytics_events_check3,
  add constraint analytics_events_event_check check (event in ('app_open','search','shortlist_add','poll_create','poll_share','poll_open','vote_cast','result_view','watch_click','share_create','share_send','share_open','share_reply')),
  add constraint analytics_events_title_event_check check (
    case when event in ('shortlist_add','vote_cast','watch_click') then title_id is not null
         when event in ('share_create','share_send','share_open','share_reply') then true
         else title_id is null end),
  add constraint analytics_events_share_method_event_check check (
    case when event='poll_share' then share_method is not null
         when event='share_send' then share_method is not null and share_method in ('copy','whatsapp')
         else share_method is null end);

create or replace function public.record_analytics_event(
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
  if p_event not in ('app_open','search','shortlist_add','poll_create','poll_share','poll_open','vote_cast','result_view','watch_click','share_create','share_send','share_open','share_reply')
     or (p_poll_id is not null and p_poll_id !~ '^[A-Za-z0-9_-]{8}$')
     or (p_title_id is not null and p_title_id !~ '^[a-z0-9-]{1,100}$')
     or (p_purpose is not null and p_purpose not in ('solo','together'))
     or (p_share_method is not null and p_share_method not in ('copy','whatsapp','result-files','result-whatsapp'))
     or (p_tester_tag is not null and p_tester_tag !~ '^[a-z0-9-]{1,40}$')
     or p_session_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     or (p_event in ('poll_create','poll_share','poll_open','vote_cast','result_view') and p_poll_id is null)
     or (p_event not in ('poll_create','poll_share','poll_open','vote_cast','result_view','watch_click') and p_poll_id is not null)
     or (p_event in ('shortlist_add','vote_cast','watch_click') and p_title_id is null)
     or (p_event not in ('shortlist_add','vote_cast','watch_click','share_create','share_send','share_open','share_reply') and p_title_id is not null)
     or ((p_event = 'poll_create') <> (p_purpose is not null))
     or ((p_event in ('poll_share','share_send')) <> (p_share_method is not null))
     or (p_event = 'share_send' and p_share_method not in ('copy','whatsapp')) then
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


notify pgrst, 'reload schema';
commit;
