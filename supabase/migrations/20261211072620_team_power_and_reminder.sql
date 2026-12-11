-- Exhibition teams say whether their project needs an electricity supply (NULL = not answered yet: teams made before this).
-- Asked when a team is created online, editable by the leader, set from offline forms; admins see it on the Teams tab.
-- Plus: an admin button that emails paid exhibition students who still have no team.
ALTER TABLE public."Team" ADD COLUMN IF NOT EXISTS "needsPower" boolean;

DROP FUNCTION IF EXISTS public.create_team(text, text, text, text);
CREATE FUNCTION public.create_team(p_event_id text, p_name text, p_project_title text DEFAULT NULL, p_topic text DEFAULT NULL,
  p_needs_power boolean DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  r record := private.my_registration(p_event_id);
  v_name text := trim(p_name);
  v_title text := nullif(trim(p_project_title), '');
  tid text;
BEGIN
  IF r.member IS NOT NULL THEN RAISE EXCEPTION 'You are already in a team for this event' USING ERRCODE = 'PT409'; END IF;
  IF (r.ev)."teamMax" = 1 THEN RAISE EXCEPTION 'This is a solo event' USING ERRCODE = 'PT400'; END IF;
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 2 AND 60 THEN RAISE EXCEPTION 'Team names are 2 to 60 characters' USING ERRCODE = 'PT400', HINT = 'name'; END IF;
  IF length(v_title) NOT BETWEEN 3 AND 150 THEN RAISE EXCEPTION 'Project titles are 3 to 150 characters' USING ERRCODE = 'PT400', HINT = 'projectTitle'; END IF;
  IF p_topic IS NOT NULL AND p_topic NOT IN ('Artificial Intelligence & Machine Learning', 'Robotics', 'Smart Infrastructure & Engineering',
      'Emerging Technology', 'IoT & Smart Systems', 'HealthTech & Bio-Innovation', 'Climate & Sustainability',
      'Social Innovation & Entrepreneurship', 'AgriTech & Food Innovation') THEN
    RAISE EXCEPTION 'Pick a topic from the list' USING ERRCODE = 'PT400', HINT = 'topic';
  END IF;
  IF (r.ev)."category" = 'EXHIBITION' AND (v_title IS NULL OR p_topic IS NULL) THEN
    RAISE EXCEPTION 'Project title and topic are required for the exhibition' USING ERRCODE = 'PT400';
  END IF;
  IF (r.ev)."category" = 'EXHIBITION' AND p_needs_power IS NULL THEN
    RAISE EXCEPTION 'Say whether your project needs electricity' USING ERRCODE = 'PT400', HINT = 'needsPower';
  END IF;
  tid := private.new_team(p_event_id, v_name, v_title, p_topic, (r.reg)."id");
  UPDATE public."Team" SET "needsPower" = p_needs_power WHERE "id" = tid;
  RETURN tid;
END $$;
REVOKE ALL ON FUNCTION public.create_team(text, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_team(text, text, text, text, boolean) TO authenticated;

DROP FUNCTION IF EXISTS public.update_team(text, text, text, text);
CREATE FUNCTION public.update_team(p_team_id text, p_name text, p_project_title text DEFAULT NULL, p_topic text DEFAULT NULL,
  p_needs_power boolean DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  v_name text := trim(p_name);
  v_title text := nullif(trim(p_project_title), '');
  v_exhibition boolean;
BEGIN
  PERFORM private.my_team_registration(p_team_id, true);
  PERFORM private.rate_limit('team-edit:' || private.my_student(), 20, 60);
  IF EXISTS (SELECT 1 FROM public."Score" WHERE "teamId" = p_team_id) THEN
    RAISE EXCEPTION 'The team is locked after judging starts' USING ERRCODE = 'PT409';
  END IF;
  SELECT e."category" = 'EXHIBITION' INTO v_exhibition FROM public."Team" t JOIN public."Event" e ON e."id" = t."eventId" WHERE t."id" = p_team_id;
  IF v_name IS NULL OR length(v_name) NOT BETWEEN 2 AND 60 THEN RAISE EXCEPTION 'Team names are 2 to 60 characters' USING ERRCODE = 'PT400', HINT = 'name'; END IF;
  IF NOT v_exhibition THEN
    UPDATE public."Team" SET "name" = v_name WHERE "id" = p_team_id;
    RETURN;
  END IF;
  IF v_title IS NULL OR length(v_title) NOT BETWEEN 3 AND 150 THEN RAISE EXCEPTION 'Project titles are 3 to 150 characters' USING ERRCODE = 'PT400', HINT = 'projectTitle'; END IF;
  -- Same list as create_team, register_event and EXHIBITION_TOPICS in packages/shared.
  IF p_topic IS NULL OR p_topic NOT IN ('Artificial Intelligence & Machine Learning', 'Robotics', 'Smart Infrastructure & Engineering',
      'Emerging Technology', 'IoT & Smart Systems', 'HealthTech & Bio-Innovation', 'Climate & Sustainability',
      'Social Innovation & Entrepreneurship', 'AgriTech & Food Innovation') THEN
    RAISE EXCEPTION 'Pick a theme from the list' USING ERRCODE = 'PT400', HINT = 'topic';
  END IF;
  -- NULL keeps the current answer (an older page that doesn't send it).
  UPDATE public."Team" SET "name" = v_name, "projectTitle" = v_title, "topic" = p_topic, "needsPower" = coalesce(p_needs_power, "needsPower")
  WHERE "id" = p_team_id;
  UPDATE public."Registration" SET "topic" = p_topic
  WHERE "id" IN (SELECT "registrationId" FROM public."TeamMember" WHERE "teamId" = p_team_id);
END $$;
REVOKE ALL ON FUNCTION public.update_team(text, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_team(text, text, text, text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_teams()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  PERFORM private.my_admin();
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', t."id", 'name', t."name", 'eventId', e."id", 'event', e."name", 'category', e."category",
      'projectTitle', t."projectTitle", 'topic', t."topic", 'needsPower', t."needsPower", 'rank', t."rank", 'createdAt', t."createdAt",
      'members', coalesce((SELECT jsonb_agg(jsonb_build_object('name', u."name", 'avantraId', s."avantraId", 'grade', s."grade",
          'section', s."section", 'school', s."schoolName", 'isLeader', m."isLeader", 'paid', s."feePaidAt" IS NOT NULL)
          ORDER BY m."isLeader" DESC, m."joinedAt")
        FROM public."TeamMember" m JOIN public."Registration" r ON r."id" = m."registrationId"
        JOIN public."Student" s ON s."userId" = r."studentId" JOIN public."User" u ON u."id" = s."userId"
        WHERE m."teamId" = t."id"), '[]'::jsonb))
    ORDER BY e."name", t."createdAt" DESC)
    FROM public."Team" t JOIN public."Event" e ON e."id" = t."eventId"), '[]'::jsonb);
END $$;

-- Offline forms: the electricity answer from the paper form. Names the desk couldn't read arrive as placeholders from the route.
DROP FUNCTION IF EXISTS public.admin_offline_team(uuid[], text, text, text, text, text, text, text);
CREATE FUNCTION public.admin_offline_team(p_user_ids uuid[], p_school text, p_category text, p_topic text,
  p_contact_name text, p_contact_phone text, p_needs_power boolean, p_utr text DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  admin uuid := private.my_admin();
  n int := coalesce(array_length(p_user_ids, 1), 0);
  v_school text := trim(p_school);
  v_contact text := trim(p_contact_name);
  v_utr text := nullif(trim(p_utr), '');
  v_note text := nullif(trim(p_note), '');
  v_grade int := CASE upper(p_category) WHEN 'JUNIOR' THEN 6 WHEN 'SENIOR' THEN 9 END; -- class unknown: first class of the category
  ev public."Event";
  u public."User";
  s public."Student";
  reg_id text;
  tid text;
  team_name text;
  members jsonb := '[]'::jsonb;
BEGIN
  IF n NOT BETWEEN 1 AND 3 THEN RAISE EXCEPTION 'A team has 1 to 3 students' USING ERRCODE = 'PT400', HINT = 'members'; END IF;
  IF v_grade IS NULL THEN RAISE EXCEPTION 'Pick Junior or Senior' USING ERRCODE = 'PT400', HINT = 'category'; END IF;
  IF p_needs_power IS NULL THEN RAISE EXCEPTION 'Say whether the project needs electricity' USING ERRCODE = 'PT400', HINT = 'needsPower'; END IF;
  IF p_topic IS NULL OR p_topic NOT IN ('Artificial Intelligence & Machine Learning', 'Robotics',
      'Smart Infrastructure & Engineering', 'Emerging Technology', 'IoT & Smart Systems', 'HealthTech & Bio-Innovation',
      'Climate & Sustainability', 'Social Innovation & Entrepreneurship', 'AgriTech & Food Innovation') THEN
    RAISE EXCEPTION 'Pick a theme from the list' USING ERRCODE = 'PT400', HINT = 'topic';
  END IF;
  IF v_contact IS NULL OR length(v_contact) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'Type the school contact''s name' USING ERRCODE = 'PT400', HINT = 'contactName'; END IF;
  IF v_utr IS NOT NULL AND v_utr !~ '^[0-9]{12}$' THEN RAISE EXCEPTION 'UTR is 12 digits' USING ERRCODE = 'PT400', HINT = 'utr'; END IF;
  IF length(v_note) > 200 THEN RAISE EXCEPTION 'At most 200 characters' USING ERRCODE = 'PT400', HINT = 'note'; END IF;

  SELECT * INTO ev FROM public."Event" WHERE "slug" = 'exhibition' FOR UPDATE;
  IF ev.capacity IS NOT NULL AND (SELECT count(*) FROM public."Registration" WHERE "eventId" = ev."id") + n > ev.capacity THEN
    RAISE EXCEPTION 'The exhibition is full' USING ERRCODE = 'PT409';
  END IF;

  FOR i IN 1..n LOOP
    SELECT * INTO u FROM public."User" WHERE "id" = p_user_ids[i] AND "role" = 'STUDENT' AND "email" ILIKE '%@avantra.invalid'
      AND "createdAt" > now() - interval '10 minutes' FOR UPDATE;
    IF u IS NULL OR EXISTS (SELECT 1 FROM public."Student" WHERE "userId" = u."id") THEN
      RAISE EXCEPTION 'Account not found' USING ERRCODE = 'PT404';
    END IF;
    -- The school contact's phone stands in for the student's; the parent's consent is on the signed paper form.
    s := private.insert_student(u."id", jsonb_build_object('phone', p_contact_phone, 'grade', v_grade, 'schoolName', v_school,
      'guardianPhone', p_contact_phone, 'guardianConsent', true));
    INSERT INTO public."Registration" ("eventId", "studentId", "topic") VALUES (ev."id", u."id", p_topic) RETURNING "id" INTO reg_id;
    UPDATE public."Student" SET "feePaidAt" = now() WHERE "userId" = u."id";
    BEGIN
      -- One UTR pays for the whole team: it sits on the leader's payment (UTRs pay once); the others point to it.
      INSERT INTO public."Payment" ("studentId", "amountPaise", "method", "status", "recordedById", "note", "utr")
      VALUES (u."id", private.fee_paise(u."id"), CASE WHEN v_utr IS NULL THEN 'OFFLINE' ELSE 'UPI' END::public."PaymentMethod", 'PAID', admin,
        concat_ws(' · ', 'offline form', 'school contact ' || v_contact || ' ' || p_contact_phone,
          CASE WHEN i > 1 AND v_utr IS NOT NULL THEN 'team UTR ' || v_utr END, v_note),
        CASE WHEN i = 1 THEN v_utr END);
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'UTR % is already used by another payment', v_utr USING ERRCODE = 'PT409', HINT = 'utr';
    END;
    IF i = 1 THEN
      team_name := left(u."name" || ' · ' || v_school, 60);
      tid := private.new_team(ev."id", team_name, NULL, p_topic, reg_id);
      UPDATE public."Team" SET "needsPower" = p_needs_power WHERE "id" = tid;
    ELSE
      PERFORM private.add_member(tid, reg_id);
    END IF;
    members := members || jsonb_build_object('name', u."name", 'avantraId', s."avantraId");
  END LOOP;
  RETURN jsonb_build_object('team', team_name, 'members', members);
END $$;
REVOKE ALL ON FUNCTION public.admin_offline_team(uuid[], text, text, text, text, text, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_offline_team(uuid[], text, text, text, text, text, boolean, text, text) TO authenticated;

-- Admin button: email every paid exhibition student (with a real email) who is in no team yet. Returns how many were queued.
-- shortcut: no "already reminded" record, so each press emails everyone still without a team; add one if it's pressed often.
CREATE OR REPLACE FUNCTION public.admin_remind_no_team()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE n integer := 0; x record;
BEGIN
  PERFORM private.my_admin();
  FOR x IN
    SELECT u."email", u."name", s."avantraId" FROM public."Registration" r
    JOIN public."Event" e ON e."id" = r."eventId" AND e."slug" = 'exhibition'
    JOIN public."Student" s ON s."userId" = r."studentId" JOIN public."User" u ON u."id" = s."userId"
    WHERE s."feePaidAt" IS NOT NULL AND u."disabledAt" IS NULL AND u."email" NOT ILIKE '%@avantra.invalid'
      AND NOT EXISTS (SELECT 1 FROM public."TeamMember" m WHERE m."registrationId" = r."id")
  LOOP
    PERFORM private.queue_mail(x."email", 'AVANTRA 2026: create your exhibition team',
      format(E'Hi %s,\n\nYour AVANTRA 2026 fee is paid (AVANTRA ID %s), but you are not in a Science Exhibition team yet. Only teams are judged.\n\nOpen your dashboard and create your team (1 to 3 students; working alone? create a team of one), or join a friend''s team with their code. When you create it, tell us whether your project needs an electricity supply.\nhttps://avantra.arithi.in/dashboard/teams',
        x."name", x."avantraId"));
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.admin_remind_no_team() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_remind_no_team() TO authenticated;

-- ---- Team first, pay after (2026-12-11) ----
-- Many students paid and never made a team. Now an exhibition team can be created, joined and edited before paying.
-- The final team is only its paid members: unpaid ones stay listed but aren't final (no judging count, no certificate).
-- A team with no paid member (fewer than teamMin) isn't final and can't be judged.
CREATE OR REPLACE FUNCTION private.assert_team_fee(p_event_id text, p_registration_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- No fee check any more: teams open before payment. Kept because new_team, add_member and request_join call it.
  RETURN;
END $$;
REVOKE ALL ON FUNCTION private.assert_team_fee(text, text) FROM PUBLIC, anon, authenticated;

-- Teammates see who has paid, so the team knows what is left before it is final.
CREATE OR REPLACE FUNCTION private.person(p_registration_id text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT jsonb_build_object('student', jsonb_build_object('avantraId', s."avantraId", 'feePaid', s."feePaidAt" IS NOT NULL,
    'user', jsonb_build_object('name', u."name")))
  FROM public."Registration" r JOIN public."Student" s ON s."userId" = r."studentId" JOIN public."User" u ON u."id" = s."userId"
  WHERE r."id" = p_registration_id
$$;

CREATE OR REPLACE FUNCTION public.judge_submit_scores(p_team_id text, p_scores jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  e public."Event" := private.judge_event();
  s jsonb;
  unknown text;
  paid int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public."Team" WHERE "id" = p_team_id AND "eventId" = e."id") THEN
    RAISE EXCEPTION 'Team not in your event' USING ERRCODE = 'PT404';
  END IF;
  IF (SELECT count(*) FROM public."TeamMember" WHERE "teamId" = p_team_id) < e."teamMin" THEN
    RAISE EXCEPTION 'This team needs % members before it can be judged', e."teamMin" USING ERRCODE = 'PT409';
  END IF;
  IF e."category" = 'EXHIBITION' THEN
    SELECT count(*) INTO paid FROM public."TeamMember" m JOIN public."Registration" r ON r."id" = m."registrationId"
    JOIN public."Student" st ON st."userId" = r."studentId" WHERE m."teamId" = p_team_id AND st."feePaidAt" IS NOT NULL;
    IF paid < greatest(e."teamMin", 1) THEN
      RAISE EXCEPTION 'This team is not final: nobody in it has paid yet. Send them to the desk.' USING ERRCODE = 'PT409';
    END IF;
  END IF;
  IF jsonb_typeof(p_scores) IS DISTINCT FROM 'array' OR jsonb_array_length(p_scores) NOT BETWEEN 1 AND 10 THEN
    RAISE EXCEPTION 'Send 1 to 10 scores' USING ERRCODE = 'PT400';
  END IF;
  SELECT string_agg(x->>'criterion', ', ') INTO unknown FROM jsonb_array_elements(p_scores) x
  WHERE NOT coalesce(x->>'criterion' = ANY (e."judgingCriteria"), false);
  IF unknown IS NOT NULL THEN RAISE EXCEPTION 'Unknown criteria: %', unknown USING ERRCODE = 'PT400'; END IF;
  FOR s IN SELECT * FROM jsonb_array_elements(p_scores) LOOP
    IF jsonb_typeof(s->'points') IS DISTINCT FROM 'number' OR (s->>'points')::numeric NOT IN (0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10) THEN
      RAISE EXCEPTION 'Points are whole numbers from 0 to 10' USING ERRCODE = 'PT400';
    END IF;
    INSERT INTO public."Score" ("teamId", "judgeId", "criterion", "points") VALUES (p_team_id, auth.uid(), s->>'criterion', (s->>'points')::int)
    ON CONFLICT ("teamId", "judgeId", "criterion") DO UPDATE SET "points" = EXCLUDED."points";
  END LOOP;
  RETURN private.team_for_judge(p_team_id);
END $$;

-- Exhibition certificates only for paid (final) members; other events as before (checked in).
CREATE OR REPLACE FUNCTION public.admin_issue_certificates(p_event_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  reg text;
  n int := 0;
  ex boolean;
BEGIN
  PERFORM private.my_admin();
  SELECT "category" = 'EXHIBITION' INTO ex FROM public."Event" WHERE "id" = p_event_id;
  IF ex IS NULL THEN RAISE EXCEPTION 'Event not found' USING ERRCODE = 'PT404'; END IF;
  FOR reg IN SELECT r."id" FROM public."Registration" r JOIN public."Student" s ON s."userId" = r."studentId"
    WHERE r."eventId" = p_event_id AND r."certificateCode" IS NULL AND (NOT ex OR s."feePaidAt" IS NOT NULL)
      AND EXISTS (SELECT 1 FROM public."CheckIn" c WHERE c."studentId" = r."studentId") FOR UPDATE OF r
  LOOP
    FOR attempt IN 1..5 LOOP -- retry when a random code clashes
      BEGIN
        UPDATE public."Registration" SET "certificateCode" = private.random_code(10), "certificateIssuedAt" = now() WHERE "id" = reg;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        IF attempt = 5 THEN RAISE; END IF;
      END;
    END LOOP;
    n := n + 1;
  END LOOP;
  RETURN jsonb_build_object('issuedNow', n,
    'issued', (SELECT count(*) FROM public."Registration" WHERE "eventId" = p_event_id AND "certificateCode" IS NOT NULL),
    'notCheckedIn', (SELECT count(*) FROM public."Registration" r WHERE r."eventId" = p_event_id
      AND NOT EXISTS (SELECT 1 FROM public."CheckIn" c WHERE c."studentId" = r."studentId")));
END $$;
