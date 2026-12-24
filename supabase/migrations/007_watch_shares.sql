-- Run once as postgres AFTER the existing poll migrations; no poll data or RPC changes.
begin;
create role dekho_watch_share_api nologin noinherit nobypassrls;
grant dekho_watch_share_api to postgres;
grant usage on schema public to dekho_watch_share_api;
grant execute on function public.poll_device_id() to dekho_watch_share_api;

create table public.watch_shares (
  id uuid primary key default gen_random_uuid(),
  sender_device_id uuid not null,
  title_id text check (title_id ~ '^[a-z0-9-]{1,100}$'),
  title text not null check (char_length(title) between 1 and 160 and title ~ '[^[:space:]]' and title !~ '[[:cntrl:]]' and strpos(title,chr(8232))=0 and strpos(title,chr(8233))=0),
  rating text not null check (rating in ('loved','liked','skip')),
  take text not null default '' check (char_length(take)<=80 and take !~ '[[:cntrl:]]' and strpos(take,chr(8232))=0 and strpos(take,chr(8233))=0),
  sender_name text not null default '' check (char_length(sender_name)<=40 and sender_name !~ '[[:cntrl:]]' and strpos(sender_name,chr(8232))=0 and strpos(sender_name,chr(8233))=0),
  created_at timestamptz not null default now()
);
create index watch_shares_sender_time on public.watch_shares(sender_device_id,created_at);
create table public.watch_share_replies (
  share_id uuid not null references public.watch_shares(id) on delete cascade,
  responder_device_id uuid not null,
  reply text not null check (reply in ('will_watch','seen','not_for_me')),
  created_at timestamptz not null default now(),
  primary key (share_id,responder_device_id)
);
create index watch_share_replies_device_time on public.watch_share_replies(responder_device_id,created_at);
alter table public.watch_shares enable row level security;
alter table public.watch_share_replies enable row level security;
revoke all on public.watch_shares,public.watch_share_replies from public,anon,authenticated,service_role;
grant select,insert on public.watch_shares,public.watch_share_replies to dekho_watch_share_api;
create policy watch_share_read on public.watch_shares for select to dekho_watch_share_api using (true);
create policy watch_share_create on public.watch_shares for insert to dekho_watch_share_api with check (sender_device_id=public.poll_device_id());
-- Only the sender's counts or this device's own reply are visible through the read RPC.
create policy watch_reply_read on public.watch_share_replies for select to dekho_watch_share_api using (
  responder_device_id=public.poll_device_id() or exists (
    select 1 from public.watch_shares s where s.id=share_id and s.sender_device_id=public.poll_device_id()));
create policy watch_reply_create on public.watch_share_replies for insert to dekho_watch_share_api with check (
  responder_device_id=public.poll_device_id() and exists (
    select 1 from public.watch_shares s where s.id=share_id and s.sender_device_id<>public.poll_device_id()));

create function public.read_watch_share(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.watch_shares; device uuid:=public.poll_device_id(); owner boolean; counts jsonb; response text;
begin
  if p_id is null then return null; end if;
  select * into s from public.watch_shares where id=p_id;
  if not found then return null; end if;
  owner := coalesce(s.sender_device_id=device,false);
  if owner then
    select jsonb_build_object('will_watch',count(*) filter(where reply='will_watch'),
      'seen',count(*) filter(where reply='seen'),'not_for_me',count(*) filter(where reply='not_for_me'))
      into counts from public.watch_share_replies where share_id=p_id;
  elsif device is not null then
    select reply into response from public.watch_share_replies where share_id=p_id and responder_device_id=device;
  end if;
  return jsonb_build_object('id',s.id,'titleId',s.title_id,'title',s.title,'rating',s.rating,
    'take',s.take,'name',s.sender_name,'isSender',owner,'myReply',response,'replies',counts);
end $$;

create function public.create_watch_share(p_title_id text,p_title text,p_rating text,p_take text,p_name text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare device uuid:=public.poll_device_id(); new_id uuid;
begin
  if device is null or p_title is null or p_rating is null or p_take is null or p_name is null
    or char_length(p_title_id)>100 or char_length(p_title)>160 or char_length(p_rating)>8
    or char_length(p_take)>80 or char_length(p_name)>40 then
    raise exception 'Invalid watch share' using errcode='22023';
  end if;
  if (p_title_id is not null and p_title_id !~ '^[a-z0-9-]{1,100}$') or p_rating not in ('loved','liked','skip')
    or p_title !~ '[^[:space:]]' or p_title ~ '[[:cntrl:]]' or p_take ~ '[[:cntrl:]]' or p_name ~ '[[:cntrl:]]'
    or strpos(p_title||p_take||p_name,chr(8232))>0 or strpos(p_title||p_take||p_name,chr(8233))>0 then
    raise exception 'Invalid watch share' using errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(device::text,73007));
  if (select count(*) from public.watch_shares where sender_device_id=device and created_at>now()-interval '24 hours')>=20 then
    raise exception 'Watch share rate limit (20 per device per 24 hours)';
  end if;
  insert into public.watch_shares(sender_device_id,title_id,title,rating,take,sender_name)
    values(device,p_title_id,btrim(p_title),p_rating,btrim(p_take),btrim(p_name)) returning id into new_id;
  return public.read_watch_share(new_id);
end $$;

create function public.reply_watch_share(p_id uuid,p_reply text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare device uuid:=public.poll_device_id(); sender uuid; previous text;
begin
  if device is null or p_id is null or p_reply is null or char_length(p_reply)>10 or p_reply not in ('will_watch','seen','not_for_me') then
    raise exception 'Invalid watch reply' using errcode='22023';
  end if;
  select sender_device_id into sender from public.watch_shares where id=p_id;
  if not found or sender=device then raise exception 'Invalid watch reply' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(device::text,73008));
  select reply into previous from public.watch_share_replies where share_id=p_id and responder_device_id=device;
  if found then
    if previous<>p_reply then raise exception 'Already replied' using errcode='22023'; end if;
    return public.read_watch_share(p_id); -- idempotent retry after a lost response
  end if;
  if (select count(*) from public.watch_share_replies where responder_device_id=device and created_at>now()-interval '24 hours')>=60 then
    raise exception 'Watch reply rate limit (60 per device per 24 hours)';
  end if;
  insert into public.watch_share_replies(share_id,responder_device_id,reply) values(p_id,device,p_reply);
  return public.read_watch_share(p_id);
end $$;

grant create on schema public to dekho_watch_share_api;
alter function public.read_watch_share(uuid) owner to dekho_watch_share_api;
alter function public.create_watch_share(text,text,text,text,text) owner to dekho_watch_share_api;
alter function public.reply_watch_share(uuid,text) owner to dekho_watch_share_api;
revoke create on schema public from dekho_watch_share_api;
revoke all on function public.read_watch_share(uuid),public.create_watch_share(text,text,text,text,text),public.reply_watch_share(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.read_watch_share(uuid),public.create_watch_share(text,text,text,text,text),public.reply_watch_share(uuid,text) to anon,authenticated;
notify pgrst,'reload schema';
commit;
