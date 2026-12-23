-- Join by poll ID, not tester tag: friends can vote from an untagged device.
with created as (
  select distinct on (poll_id) poll_id, purpose
  from public.analytics_events
  where event = 'poll_create'
  order by poll_id, created_at, id
), votes as (
  select poll_id, count(*) as vote_events, count(distinct session_id) as voting_sessions
  from public.analytics_events
  where event = 'vote_cast'
  group by poll_id
)
select purposes.purpose,
  count(c.poll_id) as polls_created,
  count(v.poll_id) as polls_with_votes,
  coalesce(sum(v.vote_events), 0) as vote_events_received,
  coalesce(sum(v.voting_sessions), 0) as voting_sessions_received
from (values ('solo'), ('together')) as purposes(purpose)
left join created c on c.purpose = purposes.purpose
left join votes v on v.poll_id = c.poll_id
group by purposes.purpose
order by purposes.purpose;
