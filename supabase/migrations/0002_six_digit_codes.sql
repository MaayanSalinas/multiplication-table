-- =====================================================================
-- 0002: login codes become 6 digits (e.g. 482-739) instead of 8 characters.
-- Requested by the user: easier for kids to type, numeric keypad on the phone.
--
-- Security: 10^6 combinations. With the existing brakes (5 failures per device
-- per 15 minutes, 30 failures per hour across all devices) and a 7-day expiry,
-- the chance to guess one active code within its week is about 0.5%.
--
-- Old 8-character codes keep working until they expire (redeem accepts 6 or 8).
-- CREATE OR REPLACE keeps the existing grants on every function.
-- =====================================================================

-- 6 digits, uniformly random. Bytes come from gen_random_uuid() (cryptographic);
-- bytes >= 250 are skipped so that "% 10" has no bias.
create or replace function private.generate_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_out   text := '';
  v_bytes bytea;
  v_b     integer;
  v_pos   integer;
begin
  while char_length(v_out) < 6 loop
    v_bytes := uuid_send(gen_random_uuid());
    -- bytes 0-5 and 9-15 of a v4 UUID are fully random
    foreach v_pos in array array[0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15] loop
      v_b := get_byte(v_bytes, v_pos);
      if v_b < 250 and char_length(v_out) < 6 then
        v_out := v_out || (v_b % 10)::text;
      end if;
    end loop;
  end loop;
  return v_out;
end;
$$;

create or replace function public.create_login_code(p_profile_id uuid)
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
    'code_display', substr(v_code, 1, 3) || '-' || substr(v_code, 4, 3),
    'expires_at', v_expires
  );
end;
$$;

-- Same as 0001, except the accepted length: 6 (new codes) or 8 (old codes, until they expire).
create or replace function public.redeem_code(p_code text)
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

  perform pg_advisory_xact_lock(742600301);

  delete from public.code_attempts where attempted_at < v_now - interval '1 day';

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

  if (select count(*) from public.code_attempts t
       where not t.succeeded and t.attempted_at > v_now - c_global_window) >= c_global_max then
    return jsonb_build_object(
      'ok', false, 'reason', 'busy',
      'retry_at', (select min(t.attempted_at) + c_global_window
                     from public.code_attempts t
                    where not t.succeeded and t.attempted_at > v_now - c_global_window));
  end if;

  v_norm := private.normalize_code(p_code);
  if char_length(v_norm) not in (6, 8) then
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
