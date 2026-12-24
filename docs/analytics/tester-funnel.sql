-- Run only in the SQL editor as postgres. Each column counts distinct sessions
-- with the event, not an ordered funnel; stages can occur on different days.
select
  coalesce(tester_tag, '(untagged)') as tester_tag,
  count(distinct session_id) filter (where event = 'app_open') as opened,
  count(distinct session_id) filter (where event = 'app_open' and return_visit) as returned,
  count(distinct session_id) filter (where event = 'search') as searched,
  count(distinct session_id) filter (where event = 'shortlist_add') as shortlisted,
  count(distinct session_id) filter (where event = 'poll_create') as created,
  count(distinct session_id) filter (where event = 'poll_share') as shared,
  count(distinct session_id) filter (where event = 'poll_open') as opened_poll,
  count(distinct session_id) filter (where event = 'vote_cast') as voted,
  count(distinct session_id) filter (where event = 'result_view') as viewed_results,
  count(distinct session_id) filter (where event = 'watch_click') as clicked_watch,
  count(distinct session_id) filter (where event = 'share_create') as watch_share_created,
  count(distinct session_id) filter (where event = 'share_send') as watch_share_sent,
  count(distinct session_id) filter (where event = 'share_open') as watch_share_opened,
  count(distinct session_id) filter (where event = 'share_reply') as watch_share_replied
from public.analytics_events
group by tester_tag
order by tester_tag;
