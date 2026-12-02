-- =====================================================================
-- 0003: login codes are valid for 2 days instead of 7 (user decision, 2026-12-02).
-- With 6-digit codes this lowers the chance of guessing an active code
-- from about 1 in 200 per week to about 1 in 700 over the code's lifetime.
-- CREATE OR REPLACE keeps the existing grants.
-- =====================================================================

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
  values (p_profile_id, private.hash_code(v_code), now() + interval '2 days')
  returning expires_at into v_expires;

  return jsonb_build_object(
    'code', v_code,
    'code_display', substr(v_code, 1, 3) || '-' || substr(v_code, 4, 3),
    'expires_at', v_expires
  );
end;
$$;
