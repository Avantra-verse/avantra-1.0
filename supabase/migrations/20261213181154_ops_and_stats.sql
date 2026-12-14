-- Admin Stats tab + super-admin Ops page.
-- Stats: one read for every number (admin_stats_full). Ops: site switches kept in "Setting" (read by the
-- site through site_settings), event settings, help-a-student actions, bulk email, mail queue, clean-up,
-- and a change log of every Ops action.

-- ---------- change log ----------
CREATE TABLE private.ops_log (
  "id" bigserial PRIMARY KEY,
  "at" timestamptz NOT NULL DEFAULT now(),
  "by" uuid,
  "action" text NOT NULL,
  "detail" jsonb NOT NULL DEFAULT '{}'
);
ALTER TABLE private.ops_log ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION private.log_op(p_action text, p_detail jsonb DEFAULT '{}') RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO private.ops_log ("by", "action", "detail") VALUES (auth.uid(), p_action, coalesce(p_detail, '{}'))
$$;

CREATE FUNCTION public.admin_ops_log() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.my_super_admin();
  RETURN coalesce((SELECT jsonb_agg(x ORDER BY x."at" DESC) FROM (
    SELECT l."at", l."action", l."detail", coalesce(u."name", 'system') AS "by"
    FROM private.ops_log l LEFT JOIN public."User" u ON u."id" = l."by"
    ORDER BY l."at" DESC LIMIT 200) x), '[]');
END $$;

-- ---------- site switches ----------
-- Keys the site reads. A missing key = the old behaviour (env var or code default), so nothing changes until set.
CREATE FUNCTION private.public_setting_keys() RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT ARRAY['signup.open', 'login.open', 'popup.on', 'popup.until', 'popup.pdf', 'upi.on', 'banner']
$$;

CREATE FUNCTION public.site_settings() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_object_agg("key", "value"), '{}') FROM public."Setting" WHERE "key" = ANY (private.public_setting_keys())
$$;

CREATE FUNCTION public.admin_set_setting(p_key text, p_value text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v text := nullif(trim(p_value), ''); old text;
BEGIN
  PERFORM private.my_super_admin();
  IF NOT p_key = ANY (private.public_setting_keys()) THEN RAISE EXCEPTION 'Unknown setting' USING ERRCODE = 'PT400'; END IF;
  IF p_key IN ('signup.open', 'login.open', 'popup.on', 'upi.on') AND v IS NOT NULL AND v NOT IN ('true', 'false') THEN
    RAISE EXCEPTION 'Must be on or off' USING ERRCODE = 'PT400';
  END IF;
  IF p_key = 'popup.until' AND v IS NOT NULL AND v !~ '^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'Pick a date' USING ERRCODE = 'PT400'; END IF;
  IF p_key = 'popup.pdf' AND v IS NOT NULL AND v !~ '^https://' THEN RAISE EXCEPTION 'The link must start with https://' USING ERRCODE = 'PT400'; END IF;
  IF p_key = 'banner' AND length(v) > 200 THEN RAISE EXCEPTION 'At most 200 characters' USING ERRCODE = 'PT400'; END IF;
  SELECT "value" INTO old FROM public."Setting" WHERE "key" = p_key;
  IF v IS NULL THEN DELETE FROM public."Setting" WHERE "key" = p_key;
  ELSE INSERT INTO public."Setting" ("key", "value") VALUES (p_key, v) ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value";
  END IF;
  IF old IS DISTINCT FROM v THEN PERFORM private.log_op('setting', jsonb_build_object('key', p_key, 'from', old, 'to', v)); END IF;
  RETURN public.site_settings();
END $$;

-- ---------- events ----------
CREATE FUNCTION public.admin_update_event(p_event_id text, p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE e public."Event"; v_min int; v_max int; v_cap int; regs int;
BEGIN
  PERFORM private.my_super_admin();
  SELECT * INTO e FROM public."Event" WHERE "id" = p_event_id FOR UPDATE;
  IF e."id" IS NULL THEN RAISE EXCEPTION 'Event not found' USING ERRCODE = 'PT404'; END IF;
  v_min := coalesce((p->>'teamMin')::int, e."teamMin");
  v_max := coalesce((p->>'teamMax')::int, e."teamMax");
  v_cap := CASE WHEN p ? 'capacity' THEN (p->>'capacity')::int ELSE e."capacity" END;
  IF v_min < 1 OR v_max < v_min OR v_max > 10 THEN RAISE EXCEPTION 'Team size must be 1 to 10, smallest first' USING ERRCODE = 'PT400'; END IF;
  SELECT count(*) INTO regs FROM public."Registration" WHERE "eventId" = p_event_id;
  IF v_cap IS NOT NULL AND v_cap < regs THEN RAISE EXCEPTION '% students are already registered', regs USING ERRCODE = 'PT400'; END IF;
  UPDATE public."Event" SET "teamMin" = v_min, "teamMax" = v_max, "capacity" = v_cap,
    "registrationOpen" = coalesce((p->>'registrationOpen')::boolean, e."registrationOpen")
  WHERE "id" = p_event_id;
  PERFORM private.log_op('event', jsonb_build_object('event', e."name") || p);
END $$;

CREATE FUNCTION public.admin_close_registrations() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n int;
BEGIN
  PERFORM private.my_super_admin();
  UPDATE public."Event" SET "registrationOpen" = false WHERE "registrationOpen";
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM private.log_op('close all registrations', jsonb_build_object('events', n));
  RETURN n;
END $$;

-- ---------- mail ----------
-- Who a bulk email goes to. Offline paper-form students (@avantra.invalid) have no inbox; queue_mail skips them too.
CREATE FUNCTION private.audience(p_audience text, p_school text)
RETURNS TABLE (user_id uuid, email text, name text, school text, avantra_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT u."id", u."email", u."name", s."schoolName", s."avantraId"
  FROM public."User" u
  LEFT JOIN public."Student" s ON s."userId" = u."id"
  JOIN auth.users a ON a."id" = u."id" AND a."email_confirmed_at" IS NOT NULL
  WHERE u."role" = 'STUDENT' AND u."disabledAt" IS NULL AND u."email" NOT ILIKE '%@avantra.invalid'
    AND (p_school IS NULL OR private.school_key(s."schoolName") = private.school_key(p_school))
    AND CASE p_audience
      WHEN 'all' THEN s."userId" IS NOT NULL
      WHEN 'paid' THEN s."feePaidAt" IS NOT NULL
      WHEN 'unpaid' THEN s."userId" IS NOT NULL AND s."feePaidAt" IS NULL
      WHEN 'profile' THEN s."userId" IS NULL
      WHEN 'noteam' THEN s."feePaidAt" IS NOT NULL AND EXISTS (
        SELECT 1 FROM public."Registration" r JOIN public."Event" e ON e."id" = r."eventId" AND e."slug" = 'exhibition'
        WHERE r."studentId" = u."id" AND NOT EXISTS (SELECT 1 FROM public."TeamMember" m WHERE m."registrationId" = r."id"))
      WHEN 'leaders' THEN EXISTS (
        SELECT 1 FROM public."Registration" r JOIN public."TeamMember" m ON m."registrationId" = r."id" AND m."isLeader"
        WHERE r."studentId" = u."id")
      ELSE false END
$$;

CREATE FUNCTION public.admin_audience_counts(p_school text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE k text; out jsonb := '{}';
BEGIN
  PERFORM private.my_super_admin();
  FOREACH k IN ARRAY ARRAY['unpaid', 'noteam', 'profile', 'paid', 'all', 'leaders'] LOOP
    out := out || jsonb_build_object(k, (SELECT count(*) FROM private.audience(k, nullif(trim(p_school), ''))));
  END LOOP;
  RETURN out;
END $$;

-- {name}, {school} and {id} fill in per student. Test = one copy to the caller, filled from the first match.
CREATE FUNCTION public.admin_bulk_email(p_audience text, p_school text, p_subject text, p_body text, p_test boolean) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  me uuid := private.my_super_admin();
  v_subject text := trim(p_subject); v_body text := trim(p_body); v_school text := nullif(trim(p_school), '');
  x record; n int := 0; my_email text; s_name text; s_school text; s_id text;
BEGIN
  IF v_subject IS NULL OR length(v_subject) NOT BETWEEN 3 AND 150 THEN RAISE EXCEPTION 'Write a subject (3 to 150 characters)' USING ERRCODE = 'PT400', HINT = 'subject'; END IF;
  IF v_body IS NULL OR length(v_body) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Write the message (5 to 5000 characters)' USING ERRCODE = 'PT400', HINT = 'body'; END IF;
  IF p_audience NOT IN ('unpaid', 'noteam', 'profile', 'paid', 'all', 'leaders') THEN RAISE EXCEPTION 'Pick who gets it' USING ERRCODE = 'PT400'; END IF;
  IF p_test THEN
    SELECT "email" INTO my_email FROM public."User" WHERE "id" = me;
    SELECT a.name, a.school, a.avantra_id INTO s_name, s_school, s_id FROM private.audience(p_audience, v_school) a LIMIT 1;
    PERFORM private.queue_mail(my_email, '[TEST] ' || v_subject,
      replace(replace(replace(v_body, '{name}', coalesce(s_name, 'Student')), '{school}', coalesce(s_school, 'your school')), '{id}', coalesce(s_id, 'AV26-XXXXX')));
    RETURN 1;
  END IF;
  FOR x IN SELECT * FROM private.audience(p_audience, v_school) LOOP
    PERFORM private.queue_mail(x.email, v_subject,
      replace(replace(replace(v_body, '{name}', coalesce(x.name, '')), '{school}', coalesce(x.school, 'your school')), '{id}', coalesce(x.avantra_id, '')));
    n := n + 1;
  END LOOP;
  PERFORM private.log_op('bulk email', jsonb_build_object('audience', p_audience, 'school', v_school, 'subject', v_subject, 'sent', n));
  RETURN n;
END $$;

-- "failed" = not sent and the last try errored; the sender keeps retrying on its own schedule.
CREATE FUNCTION public.admin_mail_queue() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.my_super_admin();
  RETURN jsonb_build_object(
    'sent', (SELECT count(*) FROM private.mail_outbox WHERE "sentAt" IS NOT NULL),
    'waiting', (SELECT count(*) FROM private.mail_outbox WHERE "sentAt" IS NULL AND "lastError" IS NULL),
    'failed', (SELECT count(*) FROM private.mail_outbox WHERE "sentAt" IS NULL AND "lastError" IS NOT NULL),
    'recentFailed', coalesce((SELECT jsonb_agg(x) FROM (
      SELECT "to", "subject", "attempts", left("lastError", 200) AS "lastError", "createdAt"
      FROM private.mail_outbox WHERE "sentAt" IS NULL AND "lastError" IS NOT NULL ORDER BY "createdAt" DESC LIMIT 10) x), '[]'));
END $$;

CREATE FUNCTION public.admin_mail_retry() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n int;
BEGIN
  PERFORM private.my_super_admin();
  UPDATE private.mail_outbox SET "attempts" = 0, "nextTryAt" = now() WHERE "sentAt" IS NULL AND "lastError" IS NOT NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM private.kick_mail();
  PERFORM private.log_op('retry failed emails', jsonb_build_object('emails', n));
  RETURN n;
END $$;

-- ---------- help a student ----------
CREATE FUNCTION public.admin_find_accounts(p_q text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE q text := trim(p_q);
BEGIN
  PERFORM private.my_super_admin();
  IF q IS NULL OR length(q) < 2 THEN RETURN '[]'; END IF;
  RETURN coalesce((SELECT jsonb_agg(x ORDER BY x."createdAt" DESC) FROM (
    SELECT u."id", u."name", u."email", u."phone", u."role", u."disabledAt" IS NOT NULL AS "disabled", u."createdAt",
      a."email_confirmed_at" IS NOT NULL AS "confirmed", a."last_sign_in_at" AS "lastSignIn",
      CASE WHEN s."userId" IS NULL THEN NULL ELSE jsonb_build_object('avantraId', s."avantraId", 'school', s."schoolName",
        'grade', s."grade", 'paid', s."feePaidAt" IS NOT NULL, 'referralCode', s."referralCode") END AS "student",
      coalesce((SELECT jsonb_agg(jsonb_build_object('id', r."id", 'eventId', e."id", 'event', e."name", 'teamId', t."id",
          'team', t."name", 'isLeader', m."isLeader") ORDER BY e."name")
        FROM public."Registration" r JOIN public."Event" e ON e."id" = r."eventId"
        LEFT JOIN public."TeamMember" m ON m."registrationId" = r."id" LEFT JOIN public."Team" t ON t."id" = m."teamId"
        WHERE r."studentId" = u."id"), '[]') AS "registrations"
    FROM public."User" u
    LEFT JOIN auth.users a ON a."id" = u."id"
    LEFT JOIN public."Student" s ON s."userId" = u."id"
    WHERE u."email" ILIKE '%' || q || '%' OR u."name" ILIKE '%' || q || '%' OR u."phone" ILIKE '%' || q || '%'
      OR s."avantraId" ILIKE q
    ORDER BY u."createdAt" DESC LIMIT 20) x), '[]');
END $$;

-- For a student whose sign-up code never arrives: they set a password at sign-up, so after this they can log in.
CREATE FUNCTION public.admin_confirm_email(p_user_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_email text;
BEGIN
  PERFORM private.my_super_admin();
  UPDATE auth.users SET "email_confirmed_at" = coalesce("email_confirmed_at", now())
  WHERE "id" = p_user_id AND NOT EXISTS (SELECT 1 FROM public."User" WHERE "id" = p_user_id AND "role" <> 'STUDENT')
  RETURNING "email" INTO v_email;
  IF v_email IS NULL THEN RAISE EXCEPTION 'Student account not found' USING ERRCODE = 'PT404'; END IF;
  PERFORM private.log_op('confirm email', jsonb_build_object('email', v_email));
END $$;

-- Takes a registration out of its team: the next member becomes leader; an empty, unscored team is deleted.
CREATE FUNCTION private.drop_member(p_registration_id text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE m public."TeamMember"; next_reg text;
BEGIN
  SELECT * INTO m FROM public."TeamMember" WHERE "registrationId" = p_registration_id;
  IF m."teamId" IS NULL THEN RETURN; END IF;
  PERFORM 1 FROM public."Team" WHERE "id" = m."teamId" FOR UPDATE;
  PERFORM private.assert_not_judged(m."teamId");
  DELETE FROM public."TeamMember" WHERE "registrationId" = p_registration_id;
  SELECT "registrationId" INTO next_reg FROM public."TeamMember" WHERE "teamId" = m."teamId" ORDER BY "joinedAt" LIMIT 1;
  IF next_reg IS NULL THEN DELETE FROM public."Team" WHERE "id" = m."teamId";
  ELSIF m."isLeader" THEN UPDATE public."TeamMember" SET "isLeader" = true WHERE "registrationId" = next_reg;
  END IF;
END $$;

-- p_team = a team's invite code, or null to just take them out of their team.
CREATE FUNCTION public.admin_move_member(p_registration_id text, p_team text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public."Registration"; t public."Team";
BEGIN
  PERFORM private.my_super_admin();
  SELECT * INTO r FROM public."Registration" WHERE "id" = p_registration_id;
  IF r."id" IS NULL THEN RAISE EXCEPTION 'Registration not found' USING ERRCODE = 'PT404'; END IF;
  IF nullif(trim(p_team), '') IS NOT NULL THEN
    SELECT * INTO t FROM public."Team" WHERE upper("inviteCode") = upper(trim(p_team));
    IF t."id" IS NULL THEN RAISE EXCEPTION 'No team has that code' USING ERRCODE = 'PT404', HINT = 'team'; END IF;
    IF t."eventId" <> r."eventId" THEN RAISE EXCEPTION 'That team is in a different event' USING ERRCODE = 'PT400', HINT = 'team'; END IF;
    IF EXISTS (SELECT 1 FROM public."TeamMember" WHERE "registrationId" = r."id" AND "teamId" = t."id") THEN
      RAISE EXCEPTION 'They are already in that team' USING ERRCODE = 'PT409', HINT = 'team';
    END IF;
  END IF;
  PERFORM private.drop_member(r."id");
  IF t."id" IS NOT NULL THEN
    PERFORM private.add_member(t."id", r."id");
    UPDATE public."TeamMember" SET "isLeader" = true
    WHERE "registrationId" = r."id" AND NOT EXISTS (SELECT 1 FROM public."TeamMember" WHERE "teamId" = t."id" AND "isLeader");
  END IF;
  PERFORM private.log_op(CASE WHEN t."id" IS NULL THEN 'remove from team' ELSE 'move to team' END,
    jsonb_build_object('student', (SELECT "name" FROM public."User" WHERE "id" = r."studentId"), 'team', t."name"));
END $$;

CREATE FUNCTION public.admin_make_leader(p_registration_id text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_team text;
BEGIN
  PERFORM private.my_super_admin();
  SELECT "teamId" INTO v_team FROM public."TeamMember" WHERE "registrationId" = p_registration_id;
  IF v_team IS NULL THEN RAISE EXCEPTION 'They are not in a team' USING ERRCODE = 'PT404'; END IF;
  UPDATE public."TeamMember" SET "isLeader" = ("registrationId" = p_registration_id) WHERE "teamId" = v_team;
  PERFORM private.log_op('make leader', jsonb_build_object('team', (SELECT "name" FROM public."Team" WHERE "id" = v_team),
    'student', (SELECT u."name" FROM public."Registration" r JOIN public."User" u ON u."id" = r."studentId" WHERE r."id" = p_registration_id)));
END $$;

-- ---------- clean-up ----------
CREATE FUNCTION public.admin_school_names() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.my_super_admin();
  RETURN coalesce((SELECT jsonb_agg(x ORDER BY lower(x."name")) FROM (
    SELECT trim("schoolName") AS "name", count(*) AS "students", count("feePaidAt") AS "paid"
    FROM public."Student" GROUP BY trim("schoolName")) x), '[]');
END $$;

CREATE FUNCTION public.admin_merge_schools(p_from text[], p_to text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_to text := regexp_replace(trim(p_to), '\s+', ' ', 'g'); n int;
BEGIN
  PERFORM private.my_super_admin();
  IF v_to IS NULL OR length(v_to) NOT BETWEEN 3 AND 200 THEN RAISE EXCEPTION 'Type the school name to keep' USING ERRCODE = 'PT400', HINT = 'to'; END IF;
  IF coalesce(array_length(p_from, 1), 0) = 0 THEN RAISE EXCEPTION 'Tick the spellings to merge' USING ERRCODE = 'PT400'; END IF;
  UPDATE public."Student" SET "schoolName" = v_to WHERE trim("schoolName") = ANY (p_from) AND "schoolName" IS DISTINCT FROM v_to;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM private.log_op('merge schools', jsonb_build_object('into', v_to, 'spellings', to_jsonb(p_from), 'students', n));
  RETURN n;
END $$;

CREATE FUNCTION public.admin_test_accounts() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.my_super_admin();
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', "id", 'name', "name", 'email', "email", 'role', "role") ORDER BY "email")
    FROM public."User"
    WHERE NOT "superAdmin" AND ("email" ILIKE '%@avantra.test' OR "email" ILIKE 'e2e%' OR "email" ILIKE '%+e2e%')), '[]');
END $$;

CREATE FUNCTION public.admin_clear_referral(p_code text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n int;
BEGIN
  PERFORM private.my_super_admin();
  UPDATE public."Student" SET "referralCode" = NULL WHERE upper("referralCode") = upper(trim(p_code));
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM private.log_op('clear referral code', jsonb_build_object('code', upper(trim(p_code)), 'students', n));
  RETURN n;
END $$;

-- ---------- Ops page state ----------
CREATE FUNCTION public.admin_ops_state() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM private.my_super_admin();
  RETURN jsonb_build_object(
    'settings', public.site_settings(),
    'events', coalesce((SELECT jsonb_agg(jsonb_build_object('id', e."id", 'name', e."name", 'registrationOpen', e."registrationOpen",
        'teamMin', e."teamMin", 'teamMax', e."teamMax", 'capacity', e."capacity",
        'registrations', (SELECT count(*) FROM public."Registration" r WHERE r."eventId" = e."id"))
      ORDER BY e."name") FROM public."Event" e), '[]'));
END $$;

-- ---------- Stats tab ----------
-- Dates and hours in India time. Schools grouped ignoring case and spaces (merge spellings in Ops for the rest).
CREATE FUNCTION public.admin_stats_full() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE first_day date;
BEGIN
  PERFORM private.my_admin();
  SELECT min((u."createdAt" AT TIME ZONE 'Asia/Kolkata')::date) INTO first_day FROM public."Student" s JOIN public."User" u ON u."id" = s."userId";
  RETURN jsonb_build_object(
    'base', public.admin_stats(),
    'accounts', (SELECT count(*) FROM public."User" WHERE "role" = 'STUDENT'),
    'paper', (SELECT jsonb_build_object('students', count(*), 'paid', count(s."feePaidAt")) FROM public."Student" s JOIN public."User" u ON u."id" = s."userId" WHERE u."email" ILIKE '%@avantra.invalid'),
    'consent', (SELECT count(*) FROM public."Student" WHERE "guardianConsentAt" IS NOT NULL),
    'stay', (SELECT count(*) FROM public."Student" WHERE "accommodation"),
    'methods', coalesce((SELECT jsonb_object_agg(m, jsonb_build_object('count', c, 'paise', p)) FROM (
      SELECT "method"::text m, count(*) c, sum("amountPaise") p FROM public."Payment" WHERE "status" = 'PAID' GROUP BY 1) x), '{}'),
    'daily', coalesce((SELECT jsonb_agg(jsonb_build_array(to_char(d, 'YYYY-MM-DD'),
        (SELECT count(*) FROM public."Student" s JOIN public."User" u ON u."id" = s."userId" WHERE (u."createdAt" AT TIME ZONE 'Asia/Kolkata')::date = d),
        (SELECT count(*) FROM public."Student" s WHERE (s."feePaidAt" AT TIME ZONE 'Asia/Kolkata')::date = d)) ORDER BY d)
      FROM generate_series(first_day, (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day') d), '[]'),
    'hours', (SELECT jsonb_agg(jsonb_build_array(h,
        (SELECT count(*) FROM public."Student" s JOIN public."User" u ON u."id" = s."userId" WHERE extract(hour FROM u."createdAt" AT TIME ZONE 'Asia/Kolkata') = h),
        (SELECT count(*) FROM public."Student" s WHERE extract(hour FROM s."feePaidAt" AT TIME ZONE 'Asia/Kolkata') = h)) ORDER BY h)
      FROM generate_series(0, 23) h),
    'payTiming', (SELECT jsonb_build_object('withinDay', count(*) FILTER (WHERE s."feePaidAt" - u."createdAt" < interval '1 day'),
        'medianHours', round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM s."feePaidAt" - u."createdAt") / 3600))::numeric, 1))
      FROM public."Student" s JOIN public."User" u ON u."id" = s."userId" WHERE s."feePaidAt" IS NOT NULL),
    'grades', coalesce((SELECT jsonb_agg(jsonb_build_object('grade', "grade", 'students', n, 'paid', p) ORDER BY "grade") FROM (
      SELECT "grade", count(*) n, count("feePaidAt") p FROM public."Student" GROUP BY "grade") x), '[]'),
    'schools', coalesce((SELECT jsonb_agg(x ORDER BY x."students" DESC) FROM (
      SELECT mode() WITHIN GROUP (ORDER BY trim(s."schoolName")) AS "name", count(DISTINCT trim(s."schoolName")) AS "spellings",
        count(*) AS "students", count(s."feePaidAt") AS "paid",
        coalesce(sum((SELECT sum(p."amountPaise") FROM public."Payment" p WHERE p."studentId" = s."userId" AND p."status" = 'PAID')), 0) AS "paise"
      FROM public."Student" s GROUP BY private.school_key(s."schoolName")) x), '[]'),
    'exhibition', (WITH tm AS (
        SELECT t."id", t."needsPower", t."topic", count(m.*) AS size, count(m.*) FILTER (WHERE s."feePaidAt" IS NOT NULL) AS paid
        FROM public."Team" t JOIN public."Event" e ON e."id" = t."eventId" AND e."slug" = 'exhibition'
        LEFT JOIN public."TeamMember" m ON m."teamId" = t."id" LEFT JOIN public."Registration" r ON r."id" = m."registrationId"
        LEFT JOIN public."Student" s ON s."userId" = r."studentId" GROUP BY t."id")
      SELECT jsonb_build_object('teams', count(*), 'members', coalesce(sum(size), 0),
        'final', count(*) FILTER (WHERE size > 0 AND paid = size), 'waiting', count(*) FILTER (WHERE paid < size),
        'power', jsonb_build_object('yes', count(*) FILTER (WHERE "needsPower"), 'no', count(*) FILTER (WHERE NOT "needsPower"), 'unanswered', count(*) FILTER (WHERE "needsPower" IS NULL)),
        'themes', coalesce((SELECT jsonb_agg(jsonb_build_object('topic', topic, 'teams', n) ORDER BY n DESC) FROM (SELECT coalesce(topic, 'No theme') topic, count(*) n FROM tm GROUP BY 1) y), '[]'),
        'noTeam', (SELECT count(*) FROM public."Registration" r JOIN public."Event" e ON e."id" = r."eventId" AND e."slug" = 'exhibition'
          WHERE NOT EXISTS (SELECT 1 FROM public."TeamMember" m WHERE m."registrationId" = r."id"))) FROM tm),
    'merch', (SELECT jsonb_build_object(
        'paidOrders', count(*) FILTER (WHERE "status" = 'PAID'), 'paidPaise', coalesce(sum("totalPaise") FILTER (WHERE "status" = 'PAID'), 0),
        'pendingOrders', count(*) FILTER (WHERE "status" = 'PENDING'),
        'items', coalesce((SELECT jsonb_agg(jsonb_build_object('name', i."name", 'qty', q) ORDER BY q DESC) FROM (
          SELECT oi."itemId", sum(oi."quantity") q FROM public."MerchOrderItem" oi JOIN public."MerchOrder" o ON o."id" = oi."orderId" AND o."status" = 'PAID' GROUP BY 1) y
          JOIN public."MerchItem" i ON i."id" = y."itemId"), '[]'),
        'sizes', coalesce((SELECT jsonb_object_agg(coalesce(oi."size", '-'), q) FROM (
          SELECT oi."size", sum(oi."quantity") q FROM public."MerchOrderItem" oi JOIN public."MerchOrder" o ON o."id" = oi."orderId" AND o."status" = 'PAID' GROUP BY 1) oi), '{}'))
      FROM public."MerchOrder"),
    'eventDay', jsonb_build_object(
      'gate', (SELECT count(DISTINCT "studentId") FROM public."CheckIn"),
      'wallPlayers', (SELECT count(DISTINCT "studentId") FROM public."WallAttempt"),
      'wallRight', (SELECT round(100.0 * count(*) FILTER (WHERE "correct") / nullif(count(*), 0)) FROM public."WallAttempt"),
      'judged', (SELECT count(DISTINCT "teamId") FROM public."Score"),
      'certificates', (SELECT count(*) FROM public."Registration" WHERE "certificateIssuedAt" IS NOT NULL)),
    'mail', jsonb_build_object('sent', (SELECT count(*) FROM private.mail_outbox WHERE "sentAt" IS NOT NULL),
      'failed', (SELECT count(*) FROM private.mail_outbox WHERE "sentAt" IS NULL AND "lastError" IS NOT NULL)));
END $$;

-- ---------- grants ----------
REVOKE ALL ON FUNCTION private.log_op(text, jsonb), private.public_setting_keys(), private.audience(text, text), private.drop_member(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.site_settings() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.site_settings() TO anon, authenticated;
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.admin_ops_log()', 'public.admin_set_setting(text, text)', 'public.admin_update_event(text, jsonb)',
    'public.admin_close_registrations()', 'public.admin_audience_counts(text)', 'public.admin_bulk_email(text, text, text, text, boolean)',
    'public.admin_mail_queue()', 'public.admin_mail_retry()', 'public.admin_find_accounts(text)', 'public.admin_confirm_email(uuid)',
    'public.admin_move_member(text, text)', 'public.admin_make_leader(text)', 'public.admin_school_names()',
    'public.admin_merge_schools(text[], text)', 'public.admin_test_accounts()', 'public.admin_clear_referral(text)',
    'public.admin_ops_state()', 'public.admin_stats_full()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;
