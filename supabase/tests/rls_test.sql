-- =====================================================================
-- RLS / security self-test for 0001_init.sql
--
-- How to run: paste the whole file into the Supabase SQL Editor and Run.
--
-- What it does:
--   * creates throw-away users, profiles, answers and codes
--   * impersonates each kind of caller exactly the way the Data API does
--     (role + request.jwt.claims) and checks what they can see and do
--   * undoes EVERYTHING it created (inner block is always rolled back)
--
-- How to read the outcome:
--   * all good  -> a table of checks, every row "PASS"
--                  (if the editor shows only "Success", that also means
--                   all checks passed: any failure raises an error)
--   * a failure -> an error starting with "RLS TEST FAILED" that lists
--                  the failed checks
--   * a crash   -> an error starting with "RLS TEST ABORTED" naming the
--                  step that crashed
-- Nothing is left behind in any of the three cases.
-- =====================================================================

do $test$
declare
  v_owner text := current_user;
  v_r     jsonb := '[]'::jsonb;   -- collected results; survives the rollback
  v_step  text := 'setup';
  ok      boolean;
  n       integer;
  n2      integer;
  j       jsonb;
  t       text;
  v_id    uuid;
  v_failed text;

  -- identities
  uid_admin uuid := gen_random_uuid();
  uid_a     uuid := gen_random_uuid();   -- device linked to profile A
  uid_b     uuid := gen_random_uuid();   -- device linked to profile B
  uid_x     uuid := gen_random_uuid();   -- signed in anonymously, not linked
  uid_l     uuid := gen_random_uuid();   -- used for the lockout test
  c_admin text := jsonb_build_object('sub', uid_admin, 'role', 'authenticated', 'is_anonymous', false)::text;
  c_a     text := jsonb_build_object('sub', uid_a, 'role', 'authenticated', 'is_anonymous', true)::text;
  c_b     text := jsonb_build_object('sub', uid_b, 'role', 'authenticated', 'is_anonymous', true)::text;
  c_x     text := jsonb_build_object('sub', uid_x, 'role', 'authenticated', 'is_anonymous', true)::text;
  c_l     text := jsonb_build_object('sub', uid_l, 'role', 'authenticated', 'is_anonymous', true)::text;

  -- data
  p_a   uuid := gen_random_uuid();
  p_b   uuid := gen_random_uuid();
  p_new uuid;
  ans_a uuid := gen_random_uuid();
  ans_b uuid := gen_random_uuid();
  code_1 text;
  code_2 text;
  code_3 text;
  had_admin_profile boolean;

  c_tables constant text[] := array[
    'admins', 'profiles', 'profile_devices', 'login_codes', 'code_attempts',
    'answers', 'tests', 'badges'];
  c_views constant text[] := array[
    'current_answers', 'current_tests', 'current_badges', 'stats_facts',
    'stats_hardest', 'stats_daily', 'stats_weekly', 'stats_overview'];
begin
  begin  -- ===== everything inside this block is rolled back at the end =====

    -- ---------------------------------------------------------------
    -- Setup (as the owner)
    -- ---------------------------------------------------------------
    insert into auth.users (id, instance_id, aud, role, is_anonymous, created_at, updated_at)
    values
      (uid_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', false, now(), now()),
      (uid_a,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', true,  now(), now()),
      (uid_b,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', true,  now(), now()),
      (uid_x,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', true,  now(), now()),
      (uid_l,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', true,  now(), now());

    insert into public.admins (user_id) values (uid_admin);

    select exists (select 1 from public.profiles where is_admin_profile) into had_admin_profile;

    insert into public.profiles (id, display_name) values (p_a, 'Test A'), (p_b, 'Test B');
    insert into public.profile_devices (user_id, profile_id) values (uid_a, p_a), (uid_b, p_b);

    -- A: 10 answers one hour ago: 3 x (6*7=42) and 7 x (2*3=6), all correct.
    insert into public.answers (id, profile_id, a, b, given_answer, duration_ms, mode, answered_at)
    select case when g = 1 then ans_a else gen_random_uuid() end,
           p_a,
           case when g <= 3 then 6 else 2 end,
           case when g <= 3 then 7 else 3 end,
           case when g <= 3 then 42 else 6 end,
           2000, 'practice', now() - interval '1 hour'
      from generate_series(1, 10) g;

    -- B: 2 answers one hour ago on 8*7: one wrong (54), one right (56).
    insert into public.answers (id, profile_id, a, b, given_answer, duration_ms, mode, answered_at)
    values (ans_b, p_b, 8, 7, 54, 3000, 'practice', now() - interval '1 hour'),
           (gen_random_uuid(), p_b, 8, 7, 56, 3000, 'practice', now() - interval '1 hour');

    insert into public.tests (id, profile_id, started_at, duration_ms, question_count, correct_count)
    values (gen_random_uuid(), p_a, now() - interval '1 hour', 60000, 20, 18),
           (gen_random_uuid(), p_b, now() - interval '1 hour', 90000, 20, 12);

    insert into public.badges (id, profile_id, badge_key, earned_at)
    values (gen_random_uuid(), p_a, 'first_answer', now() - interval '1 hour'),
           (gen_random_uuid(), p_b, 'first_answer', now() - interval '1 hour');

    -- ---------------------------------------------------------------
    -- Family member A: sees only A
    -- ---------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', uid_a::text, true),
            set_config('request.jwt.claims', c_a, true),
            set_config('role', 'authenticated', true);

    v_step := 'A reads exactly one profile, its own';
    select count(*), count(*) filter (where id = p_a) into n, n2 from public.profiles;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 1 and n2 = 1);

    v_step := 'A reads its own 10 answers and none of B';
    select count(*), count(*) filter (where profile_id = p_a) into n, n2 from public.answers;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 10 and n2 = 10);

    v_step := 'A reads only its own tests';
    select count(*), count(*) filter (where profile_id = p_a) into n, n2 from public.tests;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 1 and n2 = 1);

    v_step := 'A reads only its own badges';
    select count(*), count(*) filter (where profile_id = p_a) into n, n2 from public.badges;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 1 and n2 = 1);

    v_step := 'A reads only its own device row';
    select count(*), count(*) filter (where user_id = uid_a) into n, n2 from public.profile_devices;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 1 and n2 = 1);

    v_step := 'A reads nothing from login_codes, code_attempts, admins';
    select (select count(*) from public.login_codes)
         + (select count(*) from public.code_attempts)
         + (select count(*) from public.admins) into n;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 0);

    v_step := 'A sees only itself through the statistics views';
    select (select count(*) from public.stats_overview where profile_id <> p_a)
         + (select count(*) from public.stats_facts    where profile_id <> p_a)
         + (select count(*) from public.stats_hardest  where profile_id <> p_a)
         + (select count(*) from public.stats_daily    where profile_id <> p_a)
         + (select count(*) from public.stats_weekly   where profile_id <> p_a)
         + (select count(*) from public.current_answers where profile_id <> p_a)
         + (select count(*) from public.current_tests   where profile_id <> p_a)
         + (select count(*) from public.current_badges  where profile_id <> p_a) into n;
    select count(*) into n2 from public.stats_overview;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 0 and n2 = 1);

    v_step := 'statistics: A has 10 answers, 2 mastered facts, streak of 1';
    select count(*) into n from public.stats_overview
     where profile_id = p_a and total_answers = 10 and mastered_facts = 2 and current_streak = 1;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 1);

    v_step := 'statistics: 6x7 for A shows 3 attempts and mastered';
    select count(*) into n from public.stats_facts
     where profile_id = p_a and a = 6 and b = 7 and attempts = 3 and mastered;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 1);

    v_step := 'statistics: daily history for A shows one day with 10 answers';
    select count(*), max(answers) into n, n2 from public.stats_daily where profile_id = p_a;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 1 and n2 = 10);

    -- ---------------------------------------------------------------
    -- Family member A: may insert own rows, nothing else
    -- ---------------------------------------------------------------
    v_step := 'A can add an answer for itself (profile filled by the database)';
    v_id := gen_random_uuid();
    insert into public.answers (id, a, b, given_answer, duration_ms, mode, answered_at)
    values (v_id, 9, 9, 81, 1500, 'practice', now());
    select count(*) into n from public.answers where id = v_id and profile_id = p_a and is_correct;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 1);

    v_step := 'sending the same answer id twice does not create a duplicate';
    insert into public.answers (id, a, b, given_answer, duration_ms, mode, answered_at)
    values (v_id, 9, 9, 81, 1500, 'practice', now())
    on conflict (id) do nothing;
    get diagnostics n = row_count;
    select count(*) into n2 from public.answers where id = v_id;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 0 and n2 = 1);

    v_step := 'a wrong answer is stored as wrong (database computes is_correct)';
    v_id := gen_random_uuid();
    insert into public.answers (id, a, b, given_answer, duration_ms, mode, answered_at)
    values (v_id, 9, 8, 71, 1500, 'practice', now());
    select count(*) into n from public.answers where id = v_id and not is_correct;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 1);

    v_step := 'A cannot dictate is_correct';
    begin
      insert into public.answers (id, a, b, given_answer, is_correct, duration_ms, mode, answered_at)
      values (gen_random_uuid(), 9, 8, 71, true, 1500, 'practice', now());
      ok := false;
    exception when generated_always then ok := true;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'A cannot add an answer in the name of B';
    begin
      insert into public.answers (id, profile_id, a, b, given_answer, duration_ms, mode, answered_at)
      values (gen_random_uuid(), p_b, 2, 2, 4, 1000, 'practice', now());
      ok := false;
    exception when insufficient_privilege then ok := true;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'an answer dated two days in the future is rejected';
    begin
      insert into public.answers (id, a, b, given_answer, duration_ms, mode, answered_at)
      values (gen_random_uuid(), 2, 2, 4, 1000, 'practice', now() + interval '2 days');
      ok := false;
    exception when insufficient_privilege then ok := true;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'an exercise outside 1..10 is rejected';
    begin
      insert into public.answers (id, a, b, given_answer, duration_ms, mode, answered_at)
      values (gen_random_uuid(), 11, 2, 22, 1000, 'practice', now());
      ok := false;
    exception when check_violation then ok := true;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'A cannot edit an answer, not even its own';
    begin
      update public.answers set given_answer = 1 where id = ans_a;
      ok := false;
    exception when insufficient_privilege then ok := true;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'A cannot delete an answer, not even its own';
    begin
      delete from public.answers where id = ans_a;
      ok := false;
    exception when insufficient_privilege then ok := true;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'A can add its own test and badge';
    insert into public.tests (id, started_at, duration_ms, question_count, correct_count)
    values (gen_random_uuid(), now(), 55000, 20, 20);
    insert into public.badges (id, badge_key, earned_at)
    values (gen_random_uuid(), 'perfect_test', now());
    select (select count(*) from public.tests) + (select count(*) from public.badges) into n;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 4);

    v_step := 'A cannot add a test or a badge in the name of B';
    ok := true;
    begin
      insert into public.tests (id, profile_id, started_at, duration_ms, question_count, correct_count)
      values (gen_random_uuid(), p_b, now(), 55000, 20, 20);
      ok := false;
    exception when insufficient_privilege then null;
    end;
    begin
      insert into public.badges (id, profile_id, badge_key, earned_at)
      values (gen_random_uuid(), p_b, 'perfect_test', now());
      ok := false;
    exception when insufficient_privilege then null;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'A cannot edit or delete tests and badges';
    ok := true;
    begin
      update public.tests set correct_count = 20;
      ok := false;
    exception when insufficient_privilege then null;
    end;
    begin
      delete from public.tests;
      ok := false;
    exception when insufficient_privilege then null;
    end;
    begin
      update public.badges set badge_key = 'x';
      ok := false;
    exception when insufficient_privilege then null;
    end;
    begin
      delete from public.badges;
      ok := false;
    exception when insufficient_privilege then null;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'A cannot rename or delete any profile, including its own';
    update public.profiles set display_name = 'Hacked';
    get diagnostics n = row_count;
    delete from public.profiles;
    get diagnostics n2 = row_count;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 0 and n2 = 0);

    v_step := 'A cannot create a profile directly';
    begin
      insert into public.profiles (display_name) values ('Intruder');
      ok := false;
    exception when insufficient_privilege then ok := true;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'A cannot make itself admin';
    begin
      insert into public.admins (user_id) values (uid_a);
      ok := false;
    exception when insufficient_privilege then ok := true;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'A cannot link or unlink devices directly';
    ok := true;
    begin
      insert into public.profile_devices (user_id, profile_id) values (uid_x, p_b);
      ok := false;
    exception when insufficient_privilege then null;
    end;
    begin
      update public.profile_devices set profile_id = p_b where user_id = uid_a;
      ok := false;
    exception when insufficient_privilege then null;
    end;
    delete from public.profile_devices;
    get diagnostics n = row_count;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok and n = 0);

    v_step := 'A cannot write login codes directly';
    begin
      insert into public.login_codes (profile_id, code_hash, expires_at)
      values (p_b, 'x', now() + interval '1 day');
      ok := false;
    exception when insufficient_privilege then ok := true;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'A cannot call the admin functions';
    ok := true;
    begin
      perform public.create_profile('Intruder');
      ok := false;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.create_login_code(p_b);
      ok := false;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.revoke_device(uid_b);
      ok := false;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.reset_progress(p_b);
      ok := false;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.undo_reset_progress(p_b);
      ok := false;
    exception when insufficient_privilege then null;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'get_me for A: linked, not admin, profile A';
    j := public.get_me();
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      (j->>'linked')::boolean and not (j->>'is_admin')::boolean
      and (j->'profile'->>'id')::uuid = p_a);

    -- ---------------------------------------------------------------
    -- Signed-in device that has not redeemed a code
    -- ---------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', uid_x::text, true),
            set_config('request.jwt.claims', c_x, true),
            set_config('role', 'authenticated', true);

    v_step := 'unlinked device reads 0 rows from every table and view';
    n := 0;
    foreach t in array c_tables || c_views loop
      execute format('select count(*) from public.%I', t) into n2;
      n := n + n2;
    end loop;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 0);

    v_step := 'unlinked device cannot add an answer';
    begin
      insert into public.answers (id, a, b, given_answer, duration_ms, mode, answered_at)
      values (gen_random_uuid(), 2, 2, 4, 1000, 'practice', now());
      ok := false;
    exception when insufficient_privilege or not_null_violation then ok := true;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'get_me for unlinked device: not linked, not admin, no profile';
    j := public.get_me();
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      not (j->>'linked')::boolean and not (j->>'is_admin')::boolean
      and jsonb_typeof(j->'profile') = 'null');

    -- ---------------------------------------------------------------
    -- Not signed in at all (role anon)
    -- ---------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', '', true),
            set_config('request.jwt.claims', '{"role":"anon"}', true),
            set_config('role', 'anon', true);

    v_step := 'not signed in: every table and view is refused';
    ok := true;
    foreach t in array c_tables || c_views loop
      begin
        execute format('select count(*) from public.%I', t) into n2;
        ok := false;
      exception when insufficient_privilege then null;
      end;
    end loop;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'not signed in: every function is refused';
    ok := true;
    begin
      perform public.get_me();
      ok := false;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.redeem_code('ZZZZ-ZZZ0');
      ok := false;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.create_profile('Intruder');
      ok := false;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.create_login_code(p_a);
      ok := false;
    exception when insufficient_privilege then null;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    -- ---------------------------------------------------------------
    -- Admin
    -- ---------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', uid_admin::text, true),
            set_config('request.jwt.claims', c_admin, true),
            set_config('role', 'authenticated', true);

    v_step := 'admin reads both profiles and the answers of both';
    select count(*) into n from public.profiles where id in (p_a, p_b);
    select count(distinct profile_id) into n2 from public.answers where profile_id in (p_a, p_b);
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 2 and n2 = 2);

    v_step := 'admin reads devices, tests and badges of both';
    select (select count(distinct profile_id) from public.profile_devices where profile_id in (p_a, p_b))
         + (select count(distinct profile_id) from public.tests  where profile_id in (p_a, p_b))
         + (select count(distinct profile_id) from public.badges where profile_id in (p_a, p_b)) into n;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 6);

    v_step := 'admin overview has a card for A and for B';
    select count(*) into n from public.stats_overview where profile_id in (p_a, p_b);
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 2);

    v_step := 'hardest facts: 8x7 is first for B, nothing for A yet besides 9x8';
    select count(*) into n from public.stats_hardest
     where profile_id = p_b and hard_rank = 1 and a = 8 and b = 7 and wrong = 1;
    select count(*) into n2 from public.stats_hardest
     where profile_id = p_a and not (a = 9 and b = 8);
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 1 and n2 = 0);

    v_step := 'get_me for admin: is_admin';
    j := public.get_me();
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', (j->>'is_admin')::boolean);

    v_step := 'admin cannot change the admins table through the API';
    ok := true;
    begin
      insert into public.admins (user_id) values (uid_a);
      ok := false;
    exception when insufficient_privilege then null;
    end;
    begin
      delete from public.admins where user_id = uid_admin;
      ok := false;
    exception when insufficient_privilege then null;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'admin cannot edit or delete answers either';
    ok := true;
    begin
      update public.answers set given_answer = 1 where id = ans_a;
      ok := false;
    exception when insufficient_privilege then null;
    end;
    begin
      delete from public.answers where id = ans_a;
      ok := false;
    exception when insufficient_privilege then null;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);

    v_step := 'admin can create, rename and delete a profile';
    p_new := public.create_profile('  Test New  ', null, null, false);
    update public.profiles set display_name = 'Test Renamed' where id = p_new;
    select count(*) into n from public.profiles where id = p_new and display_name = 'Test Renamed';
    delete from public.profiles where id = p_new;
    select count(*) into n2 from public.profiles where id = p_new;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 1 and n2 = 0);

    if had_admin_profile then
      v_r := v_r || jsonb_build_object(
        'check', 'admin own player profile (skipped: one already exists)', 'pass', true);
    else
      v_step := 'admin can create its own player profile, linked without a code';
      p_new := public.create_profile('Test Admin', null, null, true);
      j := public.get_me();
      select count(*) into n from public.profile_devices
       where user_id = uid_admin and profile_id = p_new;
      v_r := v_r || jsonb_build_object('check', v_step, 'pass',
        n = 1 and (j->>'linked')::boolean and (j->'profile'->>'is_admin_profile')::boolean);

      v_step := 'a second admin player profile is refused';
      begin
        perform public.create_profile('Test Admin 2', null, null, true);
        ok := false;
      exception when unique_violation then ok := true;
      end;
      v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok);
    end if;

    -- ---------------------------------------------------------------
    -- Login codes
    -- ---------------------------------------------------------------
    v_step := 'admin creates a code: 6 digits, 7 days, only a fingerprint stored';
    j := public.create_login_code(p_a);
    code_1 := j->>'code';
    select count(*) into n from public.login_codes
     where profile_id = p_a and used_at is null and revoked_at is null
       and code_hash = encode(sha256(convert_to(code_1, 'UTF8')), 'hex')
       and code_hash <> code_1
       and expires_at > now() + interval '6 days 23 hours'
       and expires_at <= now() + interval '7 days';
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      n = 1 and code_1 ~ '^[0-9]{6}$'
      and j->>'code_display' = substr(code_1, 1, 3) || '-' || substr(code_1, 4, 3));

    perform set_config('request.jwt.claim.sub', uid_x::text, true),
            set_config('request.jwt.claims', c_x, true),
            set_config('role', 'authenticated', true);

    v_step := 'a wrong code is refused and leaves 4 attempts';
    j := public.redeem_code(case when code_1 = '000000' then '000-001' else '000-000' end);
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      not (j->>'ok')::boolean and j->>'reason' = 'invalid' and (j->>'attempts_left')::integer = 4);

    v_step := 'a malformed code is refused without using up an attempt';
    j := public.redeem_code('abc');
    ok := not (j->>'ok')::boolean and j->>'reason' = 'invalid_format';
    j := public.redeem_code(case when code_1 = '000002' then '000-003' else '000-002' end);
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      ok and (j->>'attempts_left')::integer = 3);

    v_step := 'the right code works, typed with spaces and a dash';
    j := public.redeem_code(substr(code_1, 1, 3) || ' - ' || substr(code_1, 4, 3));
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      (j->>'ok')::boolean and (j->'profile'->>'id')::uuid = p_a);

    v_step := 'after redeeming, the device sees profile A and its answers';
    select count(*) into n from public.profiles where id = p_a;
    select count(*) into n2 from public.answers where profile_id <> p_a;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      n = 1 and n2 = 0 and (select count(*) from public.answers) >= 10);

    perform set_config('request.jwt.claim.sub', uid_b::text, true),
            set_config('request.jwt.claims', c_b, true),
            set_config('role', 'authenticated', true);

    v_step := 'a used code does not work a second time';
    j := public.redeem_code(code_1);
    select count(*) into n from public.profile_devices where user_id = uid_b and profile_id = p_b;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      not (j->>'ok')::boolean and j->>'reason' = 'invalid' and n = 1);

    -- expired code
    perform set_config('request.jwt.claim.sub', uid_admin::text, true),
            set_config('request.jwt.claims', c_admin, true),
            set_config('role', 'authenticated', true);
    v_step := 'create a code to expire';
    code_2 := public.create_login_code(p_a)->>'code';
    perform set_config('role', v_owner, true);
    update public.login_codes set expires_at = now() - interval '1 minute'
     where code_hash = encode(sha256(convert_to(code_2, 'UTF8')), 'hex');

    perform set_config('request.jwt.claim.sub', uid_b::text, true),
            set_config('request.jwt.claims', c_b, true),
            set_config('role', 'authenticated', true);
    v_step := 'an expired code does not work';
    j := public.redeem_code(code_2);
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      not (j->>'ok')::boolean and j->>'reason' = 'invalid');

    -- revoked code: a new code for the same profile cancels the previous one
    perform set_config('request.jwt.claim.sub', uid_admin::text, true),
            set_config('request.jwt.claims', c_admin, true),
            set_config('role', 'authenticated', true);
    v_step := 'a new code cancels the previous unused code of the same profile';
    code_2 := public.create_login_code(p_a)->>'code';
    code_3 := public.create_login_code(p_a)->>'code';
    select count(*) into n from public.login_codes
     where profile_id = p_a and used_at is null and revoked_at is null and expires_at > now();
    perform set_config('request.jwt.claim.sub', uid_b::text, true),
            set_config('request.jwt.claims', c_b, true),
            set_config('role', 'authenticated', true);
    j := public.redeem_code(code_2);
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      n = 1 and not (j->>'ok')::boolean and j->>'reason' = 'invalid');

    -- ---------------------------------------------------------------
    -- Brute-force lockout (per device). code_3 is valid throughout.
    -- ---------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', uid_l::text, true),
            set_config('request.jwt.claims', c_l, true),
            set_config('role', 'authenticated', true);

    v_step := 'the 5th wrong code leaves 0 attempts and gives a retry time';
    for n in 1..5 loop
      j := public.redeem_code('ZZZZ-ZZZ' || n::text);
    end loop;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      j->>'reason' = 'invalid' and (j->>'attempts_left')::integer = 0 and j ? 'retry_at');

    v_step := 'after 5 failures even the RIGHT code is refused (locked)';
    j := public.redeem_code(code_3);
    perform set_config('role', v_owner, true);
    select count(*) into n from public.login_codes
     where code_hash = encode(sha256(convert_to(code_3, 'UTF8')), 'hex') and used_at is null;
    select count(*) into n2 from public.profile_devices where user_id = uid_l;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      not (j->>'ok')::boolean and j->>'reason' = 'locked' and j ? 'retry_at' and n = 1 and n2 = 0);

    v_step := 'once 15 minutes have passed the device may try again';
    update public.code_attempts set attempted_at = attempted_at - interval '16 minutes'
     where user_id = uid_l;
    perform set_config('role', 'authenticated', true);
    j := public.redeem_code(code_3);
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      (j->>'ok')::boolean and (j->'profile'->>'id')::uuid = p_a);

    -- ---------------------------------------------------------------
    -- Revoke a device
    -- ---------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', uid_admin::text, true),
            set_config('request.jwt.claims', c_admin, true),
            set_config('role', 'authenticated', true);
    v_step := 'admin revokes a device';
    ok := public.revoke_device(uid_l);

    perform set_config('request.jwt.claim.sub', uid_l::text, true),
            set_config('request.jwt.claims', c_l, true),
            set_config('role', 'authenticated', true);
    v_step := 'a revoked device sees nothing and cannot add answers';
    select (select count(*) from public.profiles) + (select count(*) from public.answers) into n;
    begin
      insert into public.answers (id, a, b, given_answer, duration_ms, mode, answered_at)
      values (gen_random_uuid(), 2, 2, 4, 1000, 'practice', now());
      ok := false;
    exception when insufficient_privilege or not_null_violation then null;
    end;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', ok and n = 0);

    -- ---------------------------------------------------------------
    -- Soft reset of B
    -- ---------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', uid_admin::text, true),
            set_config('request.jwt.claims', c_admin, true),
            set_config('role', 'authenticated', true);
    v_step := 'admin resets the progress of B';
    perform public.reset_progress(p_b);

    v_step := 'after reset nothing was deleted, but statistics for B start from zero';
    select count(*) into n from public.answers where profile_id = p_b;
    select count(*) into n2 from public.stats_overview
     where profile_id = p_b and total_answers = 0 and mastered_facts = 0 and test_count = 0;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 2 and n2 = 1);

    perform set_config('request.jwt.claim.sub', uid_b::text, true),
            set_config('request.jwt.claims', c_b, true),
            set_config('role', 'authenticated', true);

    v_step := 'after reset B no longer receives old answers, tests and badges';
    select (select count(*) from public.answers) + (select count(*) from public.tests)
         + (select count(*) from public.badges) into n;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 0);

    v_step := 'a late answer from before the reset is accepted but not counted; a new one counts';
    insert into public.answers (id, a, b, given_answer, duration_ms, mode, answered_at)
    values (gen_random_uuid(), 3, 3, 9, 1000, 'practice', now() - interval '2 hours');
    insert into public.answers (id, a, b, given_answer, duration_ms, mode, answered_at)
    values (gen_random_uuid(), 3, 4, 12, 1000, 'practice', now());
    select count(*) into n from public.answers;
    select count(*) into n2 from public.current_answers;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 1 and n2 = 1);

    perform set_config('request.jwt.claim.sub', uid_admin::text, true),
            set_config('request.jwt.claims', c_admin, true),
            set_config('role', 'authenticated', true);
    v_step := 'admin undoes the reset';
    perform public.undo_reset_progress(p_b);

    perform set_config('request.jwt.claim.sub', uid_b::text, true),
            set_config('request.jwt.claims', c_b, true),
            set_config('role', 'authenticated', true);
    v_step := 'undoing the reset brings all of B history back';
    select (select count(*) from public.answers) into n;
    select (select count(*) from public.tests) + (select count(*) from public.badges) into n2;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 4 and n2 = 2);

    -- ---------------------------------------------------------------
    -- Global brake: 30 failures per hour across all devices
    -- (kept last: it blocks all redeeming from here on)
    -- ---------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', uid_admin::text, true),
            set_config('request.jwt.claims', c_admin, true),
            set_config('role', 'authenticated', true);
    v_step := 'create a code for the global brake test';
    code_2 := public.create_login_code(p_b)->>'code';

    perform set_config('role', v_owner, true);
    insert into public.code_attempts (user_id, attempted_at, succeeded)
    select gen_random_uuid(), now() - interval '5 minutes', false from generate_series(1, 30);

    perform set_config('request.jwt.claim.sub', uid_a::text, true),
            set_config('request.jwt.claims', c_a, true),
            set_config('role', 'authenticated', true);
    v_step := 'after 30 failures from all devices, even a right code is paused (busy)';
    j := public.redeem_code(code_2);
    select count(*) into n from public.profile_devices where user_id = uid_a and profile_id = p_a;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      not (j->>'ok')::boolean and j->>'reason' = 'busy' and j ? 'retry_at' and n = 1);

    v_step := 'the brake does not affect a device that is already linked';
    select count(*) into n from public.answers;
    v_id := gen_random_uuid();
    insert into public.answers (id, a, b, given_answer, duration_ms, mode, answered_at)
    values (v_id, 5, 5, 25, 1000, 'practice', now());
    select count(*) into n2 from public.answers;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n2 = n + 1);

    -- ---------------------------------------------------------------
    -- Structural audit (as the owner)
    -- ---------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', '', true),
            set_config('request.jwt.claims', '', true),
            set_config('role', v_owner, true);

    v_step := 'audit: RLS is enabled on all 8 tables';
    select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
     where s.nspname = 'public' and c.relname = any (c_tables) and c.relkind = 'r' and c.relrowsecurity;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 8);

    v_step := 'audit: all 8 views run with the caller''s permissions (security_invoker)';
    select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
     where s.nspname = 'public' and c.relname = any (c_views) and c.relkind = 'v'
       and c.reloptions @> array['security_invoker=true'];
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 8);

    v_step := 'audit: role anon has no privilege on any table or view';
    select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
     where s.nspname = 'public' and c.relname = any (c_tables || c_views)
       and has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate');
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 0);

    v_step := 'audit: signed-in users have no update/delete/truncate on answers, tests, badges';
    select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
     where s.nspname = 'public' and c.relname in ('answers', 'tests', 'badges')
       and has_table_privilege('authenticated', c.oid, 'update, delete, truncate');
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 0);

    v_step := 'audit: signed-in users have no write privilege on admins, login_codes, code_attempts';
    select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
     where s.nspname = 'public' and c.relname in ('admins', 'login_codes', 'code_attempts')
       and has_table_privilege('authenticated', c.oid, 'insert, update, delete, truncate');
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 0);

    v_step := 'audit: role anon cannot execute any function in public or private';
    select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'execute');
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 0);

    v_step := 'audit: every SECURITY DEFINER function has a pinned search_path';
    select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname in ('public', 'private') and p.prosecdef
       and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) cfg
                        where cfg like 'search_path=%');
    select count(*) into n2 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname in ('public', 'private') and p.prosecdef;
    v_r := v_r || jsonb_build_object('check', v_step, 'pass', n = 0 and n2 = 10);

    v_step := 'audit: schema private is not usable by role anon';
    v_r := v_r || jsonb_build_object('check', v_step, 'pass',
      not has_schema_privilege('anon', 'private', 'usage'));

    -- Roll back everything this block did.
    raise exception using errcode = 'RB000', message = 'rollback';

  exception
    when sqlstate 'RB000' then
      null;   -- expected: all test data is gone, v_r still holds the results
    when others then
      raise exception 'RLS TEST ABORTED at step "%": % (SQLSTATE %). Nothing was changed.',
        v_step, sqlerrm, sqlstate;
  end;

  perform set_config('rls_test.results', v_r::text, false);

  select string_agg(e->>'check', ' | ') into v_failed
    from jsonb_array_elements(v_r) e
   where not (e->>'pass')::boolean;

  if v_failed is not null then
    raise exception 'RLS TEST FAILED: % of % checks failed: %',
      (select count(*) from jsonb_array_elements(v_r) e where not (e->>'pass')::boolean),
      jsonb_array_length(v_r), v_failed;
  end if;

  raise notice 'ALL % CHECKS PASSED. Nothing was changed.', jsonb_array_length(v_r);
end;
$test$;

-- Result table (shown when every check passed).
select r.ord                                   as "#",
       case when (r.e->>'pass')::boolean then 'PASS' else 'FAIL' end as result,
       r.e->>'check'                           as "check"
  from jsonb_array_elements(current_setting('rls_test.results')::jsonb) with ordinality as r(e, ord)
 order by r.ord;
