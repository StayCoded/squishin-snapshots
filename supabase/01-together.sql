-- Squish Together beta. Run as the project database owner in the SQL Editor.
-- Tables are private; only explicitly granted, membership-checked RPCs are exposed.
begin;
create schema if not exists squish_private;
revoke all on schema squish_private from public, anon, authenticated;
create table if not exists squish_private.rooms (
  id uuid primary key default gen_random_uuid(),
  invite uuid not null unique default gen_random_uuid(),
  host uuid not null,
  guest uuid,
  layout text not null default 'duo' check (layout in ('duo','alternating','grid')),
  frame text not null default 'pink',
  host_ready timestamptz,
  guest_ready timestamptz,
  starts_at timestamptz,
  attempt integer not null default 1,
  failed_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes',
  check (host is distinct from guest)
);
-- Also upgrade projects that already ran the original 01 script.
alter table squish_private.rooms add column if not exists attempt integer not null default 1;
alter table squish_private.rooms add column if not exists failed_at timestamptz;
alter table squish_private.rooms alter column expires_at set default now() + interval '15 minutes';
-- Existing rooms retain at most their new lifecycle's maximum lifetime.
update squish_private.rooms set expires_at=least(expires_at,
  case when starts_at is not null then starts_at+interval '62 minutes'
       when guest is not null then now()+interval '1 hour'
       else created_at+interval '15 minutes' end)
where expires_at>now();
create table if not exists squish_private.photos (
  room_id uuid not null references squish_private.rooms(id) on delete cascade,
  participant uuid not null,
  round integer not null check (round in (0,1)),
  jpeg text not null check (length(jpeg) between 32 and 320000),
  primary key (room_id, participant, round)
);
create table if not exists squish_private.creations (
  owner_id uuid not null, created_at timestamptz not null default now()
);
create index if not exists squish_creations_owner_idx on squish_private.creations(owner_id, created_at);
create index if not exists squish_rooms_expiry_idx on squish_private.rooms(expires_at);
alter table squish_private.rooms enable row level security;
alter table squish_private.photos enable row level security;
alter table squish_private.creations enable row level security;
revoke all on all tables in schema squish_private from public, anon, authenticated;

-- All publicly callable functions explicitly check auth.uid() and room membership.
create or replace function squish_private.lock_member(p_room uuid)
returns squish_private.rooms language plpgsql set search_path = '' as $$
declare r squish_private.rooms;
begin
  if auth.uid() is null then raise exception 'Please join the booth first.'; end if;
  select * into r from squish_private.rooms where id=p_room
    and (host=auth.uid() or guest=auth.uid()) and expires_at>now() for update;
  if not found then raise exception 'Room closed, expired or unavailable.'; end if;
  return r;
end;
$$;

create or replace function squish_private.snapshot(p_room uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare r squish_private.rooms; a integer; b integer; rounds integer; phase text;
begin
  r := squish_private.lock_member(p_room);
  rounds := case when r.layout='duo' then 1 else 2 end;
  select count(*) into a from squish_private.photos where room_id=r.id and participant=r.host;
  select count(*) into b from squish_private.photos where room_id=r.id and participant=r.guest;
  phase := case when r.starts_at is null then 'lobby'
    when r.failed_at is not null then 'failed'
    when a=rounds and b=rounds then 'complete'
    when now()>r.starts_at+interval '120 seconds' then 'timed_out'
    else 'capturing' end;
  return jsonb_build_object('id',r.id,'invite',case when r.host=auth.uid() then r.invite else null end,
    'role',case when r.host=auth.uid() then 'host' else 'guest' end,
    'guest_joined',r.guest is not null,
    'layout',r.layout,'frame',r.frame,'phase',phase,'rounds',rounds,'attempt',r.attempt,
    'host_ready',coalesce(r.host_ready>now()-interval '2 minutes',false),
    'guest_ready',coalesce(r.guest_ready>now()-interval '2 minutes',false),
    'starts_at',r.starts_at,'server_now',clock_timestamp(),
    'host_photos',a,'guest_photos',b,'expires_at',r.expires_at);
end;
$$;

create or replace function public.squish_create_room()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare room_id uuid; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Please join the booth first.'; end if;
  -- Small global beta capacity and per-user creation rate; serialize only creates.
  perform pg_advisory_xact_lock(824607102);
  if (select count(*) from squish_private.creations where owner_id=uid and created_at>now()-interval '10 minutes') >= 10 then
    raise exception 'Room creation limit reached. Try again in a few minutes.';
  end if;
  if (select count(*) from squish_private.rooms where expires_at>now()) >= 100 then
    raise exception 'The booth is full. Please try again later.';
  end if;
  insert into squish_private.creations(owner_id) values(uid);
  insert into squish_private.rooms(host) values(uid) returning id into room_id;
  return squish_private.snapshot(room_id);
end;
$$;

create or replace function public.squish_join_room(p_invite uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r squish_private.rooms; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Please join the booth first.'; end if;
  select * into r from squish_private.rooms where invite=p_invite and expires_at>now() for update;
  if not found then raise exception 'Invite is invalid, full or expired.'; end if;
  if r.host=uid or r.guest=uid then return squish_private.snapshot(r.id); end if;
  if r.guest is not null or r.starts_at is not null then raise exception 'Invite is invalid, full or expired.'; end if;
  update squish_private.rooms set guest=uid, guest_ready=null, host_ready=null, expires_at=now()+interval '1 hour' where id=r.id;
  return squish_private.snapshot(r.id);
end;
$$;

create or replace function public.squish_room_state(p_room uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return squish_private.snapshot(p_room);
end;
$$;

-- Old signatures did not identify the capture attempt. Remove them so a
-- delayed request from a previous strip cannot modify the new attempt.
drop function if exists public.squish_configure_room(uuid,text,text);
drop function if exists public.squish_set_ready(uuid,boolean);
drop function if exists public.squish_start_room(uuid);
drop function if exists public.squish_upload_photo(uuid,integer,text);
drop function if exists public.squish_room_photos(uuid);

create or replace function public.squish_configure_room(p_room uuid, p_attempt integer, p_layout text, p_frame text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r squish_private.rooms;
begin
  select * into r from squish_private.rooms where id=p_room and host=auth.uid() and expires_at>now() for update;
  if not found or r.starts_at is not null then raise exception 'Only the host can configure a waiting room.'; end if;
  if p_attempt is distinct from r.attempt then raise exception 'Capture attempt changed.'; end if;
  if p_layout is null or p_layout not in ('duo','alternating','grid') or p_frame is null then raise exception 'Unknown layout.'; end if;
  if not (p_frame in ('none','pink','lavender','dotted','hearts','film')
    or (p_layout='alternating' and p_frame in ('hk-cafe','pineapple-bun','pudding','egg-tart','angel','pudding-party','tomato-club','strawberry-milk','vintage','retro'))
    or (p_layout='grid' and p_frame in ('squishy-friends','sleepy-squishies'))) then
    raise exception 'This frame does not fit the layout.';
  end if;
  if r.layout is distinct from p_layout or r.frame is distinct from p_frame then
    update squish_private.rooms set layout=p_layout, frame=p_frame, host_ready=null, guest_ready=null where id=r.id;
  end if;
  return squish_private.snapshot(r.id);
end;
$$;

create or replace function public.squish_set_ready(p_room uuid, p_attempt integer, p_ready boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r squish_private.rooms; uid uuid := auth.uid();
begin
  select * into r from squish_private.rooms where id=p_room and (host=uid or guest=uid) and expires_at>now() for update;
  if not found or r.starts_at is not null or r.guest is null then raise exception 'Room is not ready for capture.'; end if;
  if p_attempt is distinct from r.attempt then raise exception 'Capture attempt changed.'; end if;
  if uid=r.host then update squish_private.rooms set host_ready=case when p_ready then now() else null end where id=r.id;
  else update squish_private.rooms set guest_ready=case when p_ready then now() else null end where id=r.id; end if;
  return squish_private.snapshot(r.id);
end;
$$;

create or replace function public.squish_start_room(p_room uuid, p_attempt integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r squish_private.rooms;
begin
  select * into r from squish_private.rooms where id=p_room and host=auth.uid() and expires_at>now() for update;
  if not found then raise exception 'Only the room host can start.'; end if;
  if p_attempt is distinct from r.attempt then raise exception 'Capture attempt changed.'; end if;
  if r.starts_at is not null then return squish_private.snapshot(r.id); end if;
  if r.guest is null or r.host_ready is null or r.guest_ready is null
    or r.host_ready<=now()-interval '2 minutes' or r.guest_ready<=now()-interval '2 minutes' then
    raise exception 'Both people must press Ready first.';
  end if;
  -- Server clock is authoritative; the first capture is in seven seconds.
  update squish_private.rooms set starts_at=clock_timestamp()+interval '7 seconds', expires_at=clock_timestamp()+interval '62 minutes 7 seconds' where id=r.id;
  return squish_private.snapshot(r.id);
end;
$$;

create or replace function public.squish_upload_photo(p_room uuid, p_attempt integer, p_round integer, p_jpeg text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r squish_private.rooms; uid uuid := auth.uid(); bytes bytea;
begin
  r := squish_private.lock_member(p_room);
  if p_attempt is distinct from r.attempt then raise exception 'Capture attempt changed.'; end if;
  if r.failed_at is not null or r.starts_at is null or p_round is null or p_round<0 or p_round >= (case when r.layout='duo' then 1 else 2 end)
    or now()<r.starts_at + p_round*interval '5 seconds' - interval '1 second'
    or now()>r.starts_at+interval '120 seconds' then raise exception 'Capture window closed.'; end if;
  if p_jpeg is null or length(p_jpeg) not between 32 and 320000 or left(p_jpeg,23)<>'data:image/jpeg;base64,' then
    raise exception 'Invalid or oversized photo.';
  end if;
  bytes := decode(substring(p_jpeg from 24),'base64');
  if length(bytes)<4 or substring(bytes from 1 for 3)<>decode('ffd8ff','hex') then raise exception 'Invalid JPEG.'; end if;
  insert into squish_private.photos(room_id,participant,round,jpeg) values(r.id,uid,p_round,p_jpeg)
    on conflict (room_id,participant,round) do nothing;
  -- Serialize uploads with reset/failure, and shorten retention on the first
  -- successful completion (duplicates must not extend the expiry).
  if (select count(*) from squish_private.photos where room_id=r.id) =
     (case when r.layout='duo' then 2 else 4 end) then
    update squish_private.rooms set expires_at=least(expires_at,now()+interval '1 hour') where id=r.id;
  end if;
  return squish_private.snapshot(r.id);
end;
$$;

create or replace function public.squish_room_photos(p_room uuid, p_attempt integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r squish_private.rooms; result jsonb;
begin
  r := squish_private.lock_member(p_room);
  if p_attempt is distinct from r.attempt then raise exception 'Capture attempt changed.'; end if;
  if squish_private.snapshot(r.id)->>'phase'<>'complete' then raise exception 'Both participants must finish first.'; end if;
  select jsonb_agg(jsonb_build_object('role',case when participant=r.host then 'host' else 'guest' end,'round',round,'jpeg',jpeg)
    order by round, case when participant=r.host then 0 else 1 end) into result
    from squish_private.photos where room_id=r.id;
  return result;
end;
$$;

-- Either member can report a failed capture. Keep the room and invite but
-- discard incomplete photos, stop the countdown and tell the partner via poll.
create or replace function public.squish_fail_room(p_room uuid, p_attempt integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r squish_private.rooms;
begin
  r := squish_private.lock_member(p_room);
  if p_attempt is distinct from r.attempt then raise exception 'Capture attempt changed.'; end if;
  if squish_private.snapshot(r.id)->>'phase'='capturing' then
    update squish_private.rooms set failed_at=now(), host_ready=null, guest_ready=null,
      expires_at=least(expires_at,now()+interval '1 hour') where id=r.id;
    delete from squish_private.photos where room_id=r.id;
  end if;
  return squish_private.snapshot(r.id);
end;
$$;

-- Retake in the same room. Both must consent again; IDs of prior attempts
-- are rejected by all capture/configuration RPCs, even after a delayed upload.
create or replace function public.squish_reset_room(p_room uuid, p_attempt integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r squish_private.rooms;
begin
  r := squish_private.lock_member(p_room);
  if r.host is distinct from auth.uid() then raise exception 'Only the room host can start another strip.'; end if;
  if p_attempt is distinct from r.attempt then raise exception 'Capture attempt changed.'; end if;
  if squish_private.snapshot(r.id)->>'phase' not in ('complete','failed','timed_out') then
    raise exception 'Finish the current capture first.';
  end if;
  delete from squish_private.photos where room_id=r.id;
  update squish_private.rooms set attempt=attempt+1, starts_at=null, failed_at=null,
    host_ready=null, guest_ready=null, expires_at=now()+interval '1 hour' where id=r.id;
  return squish_private.snapshot(r.id);
end;
$$;

create or replace function public.squish_close_room(p_room uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from squish_private.rooms where id=p_room and (host=auth.uid() or guest=auth.uid());
  return found;
end;
$$;

-- No anonymous or public grants; only signed-in (including anonymous-auth) users.
revoke execute on all functions in schema squish_private from public, anon, authenticated;
revoke execute on function public.squish_create_room(), public.squish_join_room(uuid),
  public.squish_room_state(uuid), public.squish_configure_room(uuid,integer,text,text),
  public.squish_set_ready(uuid,integer,boolean), public.squish_start_room(uuid,integer),
  public.squish_upload_photo(uuid,integer,integer,text), public.squish_room_photos(uuid,integer),
  public.squish_fail_room(uuid,integer), public.squish_reset_room(uuid,integer),
  public.squish_close_room(uuid) from public, anon, authenticated;
grant execute on function public.squish_create_room(), public.squish_join_room(uuid),
  public.squish_room_state(uuid), public.squish_configure_room(uuid,integer,text,text),
  public.squish_set_ready(uuid,integer,boolean), public.squish_start_room(uuid,integer),
  public.squish_upload_photo(uuid,integer,integer,text), public.squish_room_photos(uuid,integer),
  public.squish_fail_room(uuid,integer), public.squish_reset_room(uuid,integer),
  public.squish_close_room(uuid) to authenticated;
commit;
