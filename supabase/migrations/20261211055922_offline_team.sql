-- Offline team forms: one paper form = one exhibition team of 1-3 students. We know only their names, the school,
-- junior/senior, the theme, the school's contact person and the payment (UTR or cash). The route handler makes one
-- Auth user per name with a dummy @avantra.invalid email (no login, no mail); this makes them students, enters them
-- in the Science Exhibition as one team and marks every member paid, all or nothing.

-- Never queue mail to the dummy addresses (fee mails, set-fee etc. would otherwise retry forever).
CREATE OR REPLACE FUNCTION private.queue_mail(p_to text, p_subject text, p_text text, p_reply_to text DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO private.mail_outbox ("to", "subject", "text", "replyTo")
  SELECT p_to, p_subject, p_text, p_reply_to WHERE p_to NOT ILIKE '%@avantra.invalid'
$$;

CREATE OR REPLACE FUNCTION public.admin_offline_team(p_user_ids uuid[], p_school text, p_category text, p_topic text,
  p_contact_name text, p_contact_phone text, p_utr text DEFAULT NULL, p_note text DEFAULT NULL)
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
    ELSE
      PERFORM private.add_member(tid, reg_id);
    END IF;
    members := members || jsonb_build_object('name', u."name", 'avantraId', s."avantraId");
  END LOOP;
  RETURN jsonb_build_object('team', team_name, 'members', members);
END $$;
REVOKE ALL ON FUNCTION public.admin_offline_team(uuid[], text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_offline_team(uuid[], text, text, text, text, text, text, text) TO authenticated;
