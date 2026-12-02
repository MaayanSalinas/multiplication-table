-- =====================================================================
-- Family multiplication table - backend schema (stage 3)
-- Apply once, as a whole, in the Supabase SQL Editor.
-- Everything runs in one transaction: either all of it is applied or none.
--
-- Does NOT rely on any dashboard default:
--   * every table gets RLS enabled explicitly
--   * every privilege is revoked and then granted explicitly
-- Requires Postgres 15+ (views use security_invoker).
-- =====================================================================

begin;

-- Stop right here on an old server, before anything is created.
do $$
begin
  if current_setting('server_version_num')::integer < 150000 then
    raise exception 'Postgres 15 or newer is required, found %. Nothing was created.',
      current_setting('server_version');
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 0. Private schema: helper functions that must NOT be reachable through
--    the Data API. (Only "public" is listed under Exposed schemas.)
-- ---------------------------------------------------------------------
create schema private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------
-- 1. Core tables
-- ---------------------------------------------------------------------

-- Who is the admin. Filled by hand in the SQL Editor at setup; there is
-- no INSERT/UPDATE/DELETE grant for any API role.
create table public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- One row per family member (the admin also has a player profile).
create table public.profiles (
  id                uuid primary key default gen_random_uuid(),
  display_name      text not null check (char_length(btrim(display_name)) between 1 and 30),
  avatar            text check (char_length(avatar) <= 16),
  color             text check (char_length(color) <= 20),
  is_admin_profile  boolean not null default false,
  progress_reset_at timestamptz,
  created_at        timestamptz not null default now()
);

-- At most one profile can be the admin's own player profile.
create unique index profiles_single_admin_profile_idx
  on public.profiles (is_admin_profile) where is_admin_profile;

-- Which device (Supabase auth identity) is linked to which profile.
-- One identity -> one profile; a profile may have several devices.
create table public.profile_devices (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  profile_id   uuid not null references public.profiles (id) on delete cascade,
  linked_at    timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index profile_devices_profile_id_idx on public.profile_devices (profile_id);

-- One-time login codes. Only the SHA-256 fingerprint is stored.
create table public.login_codes (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  code_hash  text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz,
  used_by    uuid references auth.users (id) on delete set null,
  revoked_at timestamptz
);

create index login_codes_profile_id_idx on public.login_codes (profile_id);

-- Log of redeem attempts, used only for brute-force protection.
-- user_id is deliberately NOT a foreign key: deleting an auth identity
-- must not erase its failed attempts from the global counter.
create table public.code_attempts (
  id           bigint generated always as identity primary key,
  user_id      uuid not null,
  attempted_at timestamptz not null default now(),
  succeeded    boolean not null
);

create index code_attempts_user_time_idx on public.code_attempts (user_id, attempted_at desc);
create index code_attempts_failed_time_idx on public.code_attempts (attempted_at) where not succeeded;

-- ---------------------------------------------------------------------
-- 2. Private helper functions (used by RLS policies and column defaults)
--    SECURITY DEFINER so they can read the lookup tables regardless of
--    the caller's RLS; search_path is pinned to nothing.
-- ---------------------------------------------------------------------

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admins a where a.user_id = (select auth.uid())
  );
$$;

create function private.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select d.profile_id
  from public.profile_devices d
  where d.user_id = (select auth.uid());
$$;

create function private.current_reset_at()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select p.progress_reset_at
  from public.profile_devices d
  join public.profiles p on p.id = d.profile_id
  where d.user_id = (select auth.uid());
$$;

-- Fingerprint of a normalized code.
create function private.hash_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_code, 'UTF8')), 'hex');
$$;

-- Upper-case, drop separators, map look-alike letters (O->0, I/L->1).
create function private.normalize_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select translate(
    upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g')),
    'OIL', '011'
  );
$$;

-- 8 characters from a 32-letter alphabet (Crockford base32: no I, L, O, U).
-- Randomness comes from gen_random_uuid(), which uses the server's
-- cryptographic generator. Bytes 0-5, 9 and 10 of a v4 UUID are fully
-- random; 256 is a multiple of 32, so "& 31" is unbiased.
create function private.generate_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  c_alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_bytes    bytea := uuid_send(gen_random_uuid());
  v_out      text := '';
  v_pos      integer;
begin
  foreach v_pos in array array[0, 1, 2, 3, 4, 5, 9, 10] loop
    v_out := v_out || substr(c_alphabet, (get_byte(v_bytes, v_pos) & 31) + 1, 1);
  end loop;
  return v_out;
end;
$$;

-- Profile as JSON, for function return values.
create function private.profile_json(p_profile_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'display_name', p.display_name,
    'avatar', p.avatar,
    'color', p.color,
    'is_admin_profile', p.is_admin_profile,
    'progress_reset_at', p.progress_reset_at
  )
  from public.profiles p
  where p.id = p_profile_id;
$$;

revoke all on function private.is_admin() from public, anon;
revoke all on function private.current_profile_id() from public, anon;
revoke all on function private.current_reset_at() from public, anon;
revoke all on function private.hash_code(text) from public, anon;
revoke all on function private.normalize_code(text) from public, anon;
revoke all on function private.generate_code() from public, anon;
revoke all on function private.profile_json(uuid) from public, anon;

-- Only the three functions that RLS policies / column defaults call.
grant execute on function private.is_admin() to authenticated;
grant execute on function private.current_profile_id() to authenticated;
grant execute on function private.current_reset_at() to authenticated;

-- ---------------------------------------------------------------------
-- 3. Activity tables (written by the player app)
--    id is generated on the phone, so a re-sent row is recognised and
--    skipped (INSERT ... ON CONFLICT (id) DO NOTHING).
--    profile_id is filled by the database from the caller's identity.
-- ---------------------------------------------------------------------

create table public.answers (
  id           uuid primary key,
  profile_id   uuid not null default private.current_profile_id()
                 references public.profiles (id) on delete cascade,
  a            smallint not null check (a between 1 and 10),
  b            smallint not null check (b between 1 and 10),
  given_answer smallint check (given_answer between 0 and 999),
  is_correct   boolean generated always as (coalesce(given_answer = a * b, false)) stored,
  duration_ms  integer not null check (duration_ms between 0 and 86400000),
  mode         text not null check (mode in ('practice', 'test')),
  test_id      uuid,
  answered_at  timestamptz not null,
  created_at   timestamptz not null default now()
);

create index answers_profile_time_idx on public.answers (profile_id, answered_at desc);
create index answers_profile_fact_idx on public.answers (profile_id, a, b, answered_at desc);
create index answers_test_id_idx on public.answers (test_id) where test_id is not null;

create table public.tests (
  id             uuid primary key,
  profile_id     uuid not null default private.current_profile_id()
                   references public.profiles (id) on delete cascade,
  started_at     timestamptz not null,
  duration_ms    integer not null check (duration_ms between 0 and 86400000),
  question_count smallint not null default 20 check (question_count between 1 and 100),
  correct_count  smallint not null,
  created_at     timestamptz not null default now(),
  constraint tests_correct_count_check check (correct_count between 0 and question_count)
);

create index tests_profile_time_idx on public.tests (profile_id, started_at desc);

create table public.badges (
  id         uuid primary key,
  profile_id uuid not null default private.current_profile_id()
               references public.profiles (id) on delete cascade,
  badge_key  text not null check (badge_key ~ '^[a-z0-9_]{1,40}$'),
  earned_at  timestamptz not null,
  created_at timestamptz not null default now()
);

create index badges_profile_idx on public.badges (profile_id, earned_at desc);

-- ---------------------------------------------------------------------
-- 4. Row Level Security
--    Enabled on every table. Anything without a policy is denied.
--    Helper calls are wrapped in (select ...) so they run once per query.
-- ---------------------------------------------------------------------

alter table public.admins          enable row level security;
alter table public.profiles        enable row level security;
alter table public.profile_devices enable row level security;
alter table public.login_codes     enable row level security;
alter table public.code_attempts   enable row level security;
alter table public.answers         enable row level security;
alter table public.tests           enable row level security;
alter table public.badges          enable row level security;

-- admins: admin may read. Nobody may write through the API.
create policy admins_select_admin on public.admins
  for select to authenticated
  using ((select private.is_admin()));

-- profiles: a player reads their own profile; admin does everything.
create policy profiles_select_own_or_admin on public.profiles
  for select to authenticated
  using (id = (select private.current_profile_id()) or (select private.is_admin()));

create policy profiles_insert_admin on public.profiles
  for insert to authenticated
  with check ((select private.is_admin()));

create policy profiles_update_admin on public.profiles
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy profiles_delete_admin on public.profiles
  for delete to authenticated
  using ((select private.is_admin()));

-- profile_devices: a device reads its own row; admin reads and deletes.
-- Linking happens only inside redeem_code() / create_profile().
create policy profile_devices_select_own_or_admin on public.profile_devices
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

create policy profile_devices_delete_admin on public.profile_devices
  for delete to authenticated
  using ((select private.is_admin()));

-- login_codes / code_attempts: admin may read; all writes go through functions.
create policy login_codes_select_admin on public.login_codes
  for select to authenticated
  using ((select private.is_admin()));

create policy code_attempts_select_admin on public.code_attempts
  for select to authenticated
  using ((select private.is_admin()));

-- answers / tests / badges:
--   player: read own rows from after the last soft reset, insert own rows.
--   admin:  read everything.
--   nobody: update or delete (no policy and no grant).
create policy answers_select_own_or_admin on public.answers
  for select to authenticated
  using (
    (select private.is_admin())
    or (
      profile_id = (select private.current_profile_id())
      and answered_at >= coalesce((select private.current_reset_at()), '-infinity'::timestamptz)
    )
  );

create policy answers_insert_own on public.answers
  for insert to authenticated
  with check (
    profile_id = (select private.current_profile_id())
    and answered_at <= now() + interval '1 day'
  );

create policy tests_select_own_or_admin on public.tests
  for select to authenticated
  using (
    (select private.is_admin())
    or (
      profile_id = (select private.current_profile_id())
      and started_at >= coalesce((select private.current_reset_at()), '-infinity'::timestamptz)
    )
  );

create policy tests_insert_own on public.tests
  for insert to authenticated
  with check (
    profile_id = (select private.current_profile_id())
    and started_at <= now() + interval '1 day'
  );

create policy badges_select_own_or_admin on public.badges
  for select to authenticated
  using (
    (select private.is_admin())
    or (
      profile_id = (select private.current_profile_id())
      and earned_at >= coalesce((select private.current_reset_at()), '-infinity'::timestamptz)
    )
  );

create policy badges_insert_own on public.badges
  for insert to authenticated
  with check (
    profile_id = (select private.current_profile_id())
    and earned_at <= now() + interval '1 day'
  );

-- ---------------------------------------------------------------------
-- 5. Functions the app calls (RPC)
--    Every one checks the caller itself. They return JSON instead of
--    raising for "normal" failures, so that a failed redeem attempt is
--    still recorded (an exception would roll the record back).
-- ---------------------------------------------------------------------

-- Who am I? Also refreshes last_seen_at for the calling device.
create function public.get_me()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := auth.uid();
  v_profile_id uuid;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  update public.profile_devices d
     set last_seen_at = now()
   where d.user_id = v_uid
  returning d.profile_id into v_profile_id;

  return jsonb_build_object(
    'linked', v_profile_id is not null,
    'is_admin', private.is_admin(),
    'profile', private.profile_json(v_profile_id)
  );
end;
$$;

-- Redeem a one-time code: links the calling device to the code's profile.
-- Returns one of:
--   {"ok": true,  "profile": {...}}
--   {"ok": false, "reason": "invalid", "attempts_left": n [, "retry_at": ts]}
--   {"ok": false, "reason": "invalid_format"}        (not counted as an attempt)
--   {"ok": false, "reason": "locked", "retry_at": ts}  (this device: 5 failures / 15 min)
--   {"ok": false, "reason": "busy",   "retry_at": ts}  (all devices: 30 failures / hour)
create function public.redeem_code(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_device_max    constant integer  := 5;
  c_device_window constant interval := interval '15 minutes';
  c_global_max    constant integer  := 30;
  c_global_window constant interval := interval '1 hour';
  v_uid      uuid := auth.uid();
  v_now      timestamptz := now();
  v_norm     text;
  v_fails    integer;
  v_oldest   timestamptz;
  v_code     public.login_codes%rowtype;
  v_left     integer;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- One redeem at a time, database-wide. Prevents a burst of parallel
  -- requests from all passing the counters before any of them is recorded.
  perform pg_advisory_xact_lock(742600301);

  delete from public.code_attempts where attempted_at < v_now - interval '1 day';

  -- Per-device lockout.
  select count(*), min(t.attempted_at)
    into v_fails, v_oldest
    from public.code_attempts t
   where t.user_id = v_uid
     and not t.succeeded
     and t.attempted_at > v_now - c_device_window;

  if v_fails >= c_device_max then
    return jsonb_build_object('ok', false, 'reason', 'locked',
                              'retry_at', v_oldest + c_device_window);
  end if;

  -- Global brake, across all devices.
  if (select count(*) from public.code_attempts t
       where not t.succeeded and t.attempted_at > v_now - c_global_window) >= c_global_max then
    return jsonb_build_object(
      'ok', false, 'reason', 'busy',
      'retry_at', (select min(t.attempted_at) + c_global_window
                     from public.code_attempts t
                    where not t.succeeded and t.attempted_at > v_now - c_global_window));
  end if;

  v_norm := private.normalize_code(p_code);
  if char_length(v_norm) <> 8 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_format');
  end if;

  select c.*
    into v_code
    from public.login_codes c
   where c.code_hash = private.hash_code(v_norm)
     and c.used_at is null
     and c.revoked_at is null
     and c.expires_at > v_now
     for update;

  if not found then
    insert into public.code_attempts (user_id, attempted_at, succeeded)
    values (v_uid, v_now, false);

    v_left := c_device_max - v_fails - 1;
    if v_left <= 0 then
      return jsonb_build_object('ok', false, 'reason', 'invalid', 'attempts_left', 0,
                                'retry_at', coalesce(v_oldest, v_now) + c_device_window);
    end if;
    return jsonb_build_object('ok', false, 'reason', 'invalid', 'attempts_left', v_left);
  end if;

  update public.login_codes c
     set used_at = v_now, used_by = v_uid
   where c.id = v_code.id;

  insert into public.profile_devices (user_id, profile_id, linked_at, last_seen_at)
  values (v_uid, v_code.profile_id, v_now, v_now)
  on conflict (user_id) do update
     set profile_id   = excluded.profile_id,
         linked_at    = excluded.linked_at,
         last_seen_at = excluded.last_seen_at;

  insert into public.code_attempts (user_id, attempted_at, succeeded)
  values (v_uid, v_now, true);

  return jsonb_build_object('ok', true, 'profile', private.profile_json(v_code.profile_id));
end;
$$;

-- Admin: create a family member. With p_for_me the new profile becomes
-- the admin's own player profile and is linked to the admin's identity.
create function public.create_profile(
  p_display_name text,
  p_avatar       text default null,
  p_color        text default null,
  p_for_me       boolean default false
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  insert into public.profiles (display_name, avatar, color, is_admin_profile)
  values (btrim(p_display_name), p_avatar, p_color, coalesce(p_for_me, false))
  returning id into v_id;

  if coalesce(p_for_me, false) then
    insert into public.profile_devices (user_id, profile_id)
    values (auth.uid(), v_id)
    on conflict (user_id) do update
       set profile_id   = excluded.profile_id,
           linked_at    = now(),
           last_seen_at = now();
  end if;

  return v_id;
end;
$$;

-- Admin: issue a new code for a profile. Earlier unused codes of the
-- same profile are revoked. The plain code is returned once and never stored.
create function public.create_login_code(p_profile_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code    text;
  v_expires timestamptz;
begin
  if not private.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  if not exists (select 1 from public.profiles p where p.id = p_profile_id) then
    raise exception 'profile not found';
  end if;

  update public.login_codes c
     set revoked_at = now()
   where c.profile_id = p_profile_id
     and c.used_at is null
     and c.revoked_at is null;

  v_code := private.generate_code();

  insert into public.login_codes (profile_id, code_hash, expires_at)
  values (p_profile_id, private.hash_code(v_code), now() + interval '7 days')
  returning expires_at into v_expires;

  return jsonb_build_object(
    'code', v_code,
    'code_display', substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4),
    'expires_at', v_expires
  );
end;
$$;

-- Admin: unlink a device. Returns true if a link existed.
create function public.revoke_device(p_user_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  delete from public.profile_devices d where d.user_id = p_user_id;
  return found;
end;
$$;

-- Admin: soft reset. Nothing is deleted; everything before this moment
-- is simply ignored for the player and in the statistics views.
create function public.reset_progress(p_profile_id uuid)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_at timestamptz;
begin
  if not private.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  update public.profiles p
     set progress_reset_at = now()
   where p.id = p_profile_id
  returning p.progress_reset_at into v_at;

  if not found then
    raise exception 'profile not found';
  end if;

  return v_at;
end;
$$;

-- Admin: undo the reset. All history of the profile counts again.
create function public.undo_reset_progress(p_profile_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  update public.profiles p
     set progress_reset_at = null
   where p.id = p_profile_id;

  if not found then
    raise exception 'profile not found';
  end if;

  return true;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Views
--    security_invoker = true: the caller's RLS applies, so the admin sees
--    everyone and anyone else sees at most their own rows.
--    All of them ignore activity from before the profile's soft reset.
-- ---------------------------------------------------------------------

create view public.current_answers
with (security_invoker = true) as
select a.id, a.profile_id, a.a, a.b, a.given_answer, a.is_correct,
       a.duration_ms, a.mode, a.test_id, a.answered_at, a.created_at
  from public.answers a
  join public.profiles p on p.id = a.profile_id
 where a.answered_at >= coalesce(p.progress_reset_at, '-infinity'::timestamptz);

create view public.current_tests
with (security_invoker = true) as
select t.id, t.profile_id, t.started_at, t.duration_ms,
       t.question_count, t.correct_count, t.created_at
  from public.tests t
  join public.profiles p on p.id = t.profile_id
 where t.started_at >= coalesce(p.progress_reset_at, '-infinity'::timestamptz);

create view public.current_badges
with (security_invoker = true) as
select b.id, b.profile_id, b.badge_key, b.earned_at, b.created_at
  from public.badges b
  join public.profiles p on p.id = b.profile_id
 where b.earned_at >= coalesce(p.progress_reset_at, '-infinity'::timestamptz);

-- Heatmap: one row per profile x fact that was answered at least once.
-- mastered = the 3 most recent answers to this fact are all correct.
create view public.stats_facts
with (security_invoker = true) as
with ranked as (
  select ca.profile_id, ca.a, ca.b, ca.is_correct, ca.duration_ms, ca.answered_at,
         row_number() over (
           partition by ca.profile_id, ca.a, ca.b
           order by ca.answered_at desc, ca.created_at desc, ca.id desc
         ) as rn
    from public.current_answers ca
)
select r.profile_id,
       r.a,
       r.b,
       count(*)::integer                                   as attempts,
       (count(*) filter (where r.is_correct))::integer     as correct,
       (count(*) filter (where not r.is_correct))::integer as wrong,
       (count(*) filter (where r.rn <= 3 and r.is_correct)) = 3 as mastered,
       (count(*) filter (where r.rn <= 10))::integer       as recent_attempts,
       (count(*) filter (where r.rn <= 10 and not r.is_correct))::integer as recent_wrong,
       round(
         (count(*) filter (where r.rn <= 10 and not r.is_correct))::numeric
         / nullif(count(*) filter (where r.rn <= 10), 0),
         2
       )                                                   as recent_error_rate,
       round(avg(r.duration_ms))::integer                  as avg_duration_ms,
       max(r.answered_at)                                  as last_answered_at
  from ranked r
 group by r.profile_id, r.a, r.b;

-- Top 10 hardest facts per profile: most mistakes among the last 10
-- answers of each fact, ties broken by total mistakes.
create view public.stats_hardest
with (security_invoker = true) as
select h.profile_id, h.hard_rank, h.a, h.b, h.attempts, h.correct, h.wrong,
       h.recent_attempts, h.recent_wrong, h.recent_error_rate,
       h.avg_duration_ms, h.last_answered_at
  from (
    select f.*,
           row_number() over (
             partition by f.profile_id
             order by f.recent_wrong desc, f.wrong desc, f.a, f.b
           )::integer as hard_rank
      from public.stats_facts f
     where f.wrong > 0
  ) h
 where h.hard_rank <= 10;

-- Daily history, by Israel local date. Minutes count at most 2 minutes
-- per answer, so a phone left open does not inflate practice time.
create view public.stats_daily
with (security_invoker = true) as
select ca.profile_id,
       (ca.answered_at at time zone 'Asia/Jerusalem')::date as day,
       count(*)::integer                                    as answers,
       (count(*) filter (where ca.is_correct))::integer     as correct,
       round(sum(least(ca.duration_ms, 120000)) / 60000.0, 1) as minutes
  from public.current_answers ca
 group by ca.profile_id, (ca.answered_at at time zone 'Asia/Jerusalem')::date;

-- Weekly history. Weeks start on Sunday.
create view public.stats_weekly
with (security_invoker = true) as
select d.profile_id,
       (d.day - extract(dow from d.day)::integer) as week_start,
       sum(d.answers)::integer                    as answers,
       sum(d.correct)::integer                    as correct,
       sum(d.minutes)                             as minutes,
       count(*)::integer                          as active_days
  from public.stats_daily d
 group by d.profile_id, (d.day - extract(dow from d.day)::integer);

-- Overview card per profile.
-- Streak: consecutive Israel-days with at least 10 answers, alive if its
-- last day is today or yesterday.
create view public.stats_overview
with (security_invoker = true) as
with totals as (
  select ca.profile_id,
         count(*)::integer                                as total_answers,
         (count(*) filter (where ca.is_correct))::integer as total_correct,
         max(ca.answered_at)                              as last_answered_at
    from public.current_answers ca
   group by ca.profile_id
),
mastery as (
  select f.profile_id,
         (count(*) filter (where f.mastered))::integer as mastered_facts
    from public.stats_facts f
   group by f.profile_id
),
streak_days as (
  select d.profile_id, d.day
    from public.stats_daily d
   where d.answers >= 10
),
islands as (
  select s.profile_id, s.day,
         s.day - (row_number() over (partition by s.profile_id order by s.day))::integer as grp
    from streak_days s
),
streaks as (
  select i.profile_id, max(i.day) as last_day, count(*)::integer as len
    from islands i
   group by i.profile_id, i.grp
),
live_streak as (
  select s.profile_id, max(s.len) as len
    from streaks s
   where s.last_day >= (now() at time zone 'Asia/Jerusalem')::date - 1
   group by s.profile_id
),
devices as (
  select d.profile_id,
         count(*)::integer   as device_count,
         max(d.last_seen_at) as last_seen_at
    from public.profile_devices d
   group by d.profile_id
),
codes as (
  select c.profile_id, max(c.expires_at) as active_code_expires_at
    from public.login_codes c
   where c.used_at is null and c.revoked_at is null and c.expires_at > now()
   group by c.profile_id
),
test_totals as (
  select t.profile_id,
         count(*)::integer as test_count,
         max(t.started_at) as last_test_at
    from public.current_tests t
   group by t.profile_id
)
select p.id                              as profile_id,
       p.display_name,
       p.avatar,
       p.color,
       p.is_admin_profile,
       p.progress_reset_at,
       p.created_at,
       coalesce(t.total_answers, 0)      as total_answers,
       coalesce(t.total_correct, 0)      as total_correct,
       coalesce(m.mastered_facts, 0)     as mastered_facts,
       coalesce(m.mastered_facts, 0)     as mastery_percent,   -- out of 100 facts
       t.last_answered_at,
       coalesce(ls.len, 0)               as current_streak,
       coalesce(tt.test_count, 0)        as test_count,
       tt.last_test_at,
       coalesce(dv.device_count, 0)      as device_count,
       dv.last_seen_at,
       cd.active_code_expires_at
  from public.profiles p
  left join totals t       on t.profile_id  = p.id
  left join mastery m      on m.profile_id  = p.id
  left join live_streak ls on ls.profile_id = p.id
  left join test_totals tt on tt.profile_id = p.id
  left join devices dv     on dv.profile_id = p.id
  left join codes cd       on cd.profile_id = p.id;

-- ---------------------------------------------------------------------
-- 7. Privileges
--    Start from nothing for the API roles, then grant exactly what the
--    design allows. "anon" (not signed in at all) gets nothing.
-- ---------------------------------------------------------------------

revoke all on table
  public.admins, public.profiles, public.profile_devices, public.login_codes,
  public.code_attempts, public.answers, public.tests, public.badges,
  public.current_answers, public.current_tests, public.current_badges,
  public.stats_facts, public.stats_hardest, public.stats_daily,
  public.stats_weekly, public.stats_overview
from public, anon, authenticated;

grant select, insert, update, delete on table public.profiles to authenticated;
grant select, delete on table public.profile_devices to authenticated;
grant select on table public.admins, public.login_codes, public.code_attempts to authenticated;
grant select, insert on table public.answers, public.tests, public.badges to authenticated;

grant select on table
  public.current_answers, public.current_tests, public.current_badges,
  public.stats_facts, public.stats_hardest, public.stats_daily,
  public.stats_weekly, public.stats_overview
to authenticated;

revoke all on function public.get_me() from public, anon;
revoke all on function public.redeem_code(text) from public, anon;
revoke all on function public.create_profile(text, text, text, boolean) from public, anon;
revoke all on function public.create_login_code(uuid) from public, anon;
revoke all on function public.revoke_device(uuid) from public, anon;
revoke all on function public.reset_progress(uuid) from public, anon;
revoke all on function public.undo_reset_progress(uuid) from public, anon;

grant execute on function public.get_me() to authenticated;
grant execute on function public.redeem_code(text) to authenticated;
grant execute on function public.create_profile(text, text, text, boolean) to authenticated;
grant execute on function public.create_login_code(uuid) to authenticated;
grant execute on function public.revoke_device(uuid) to authenticated;
grant execute on function public.reset_progress(uuid) to authenticated;
grant execute on function public.undo_reset_progress(uuid) to authenticated;

commit;
