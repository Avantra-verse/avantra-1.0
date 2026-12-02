-- Desk / offline-form registration: account + profile + exhibition entry (classes 6-12) + stay + fee already paid
-- (UPI with UTR, or cash). The route handler creates the Auth user with a generated password; this mails it to them.
DROP FUNCTION IF EXISTS public.admin_walk_in(uuid, jsonb, text);

CREATE OR REPLACE FUNCTION public.admin_walk_in(p_user_id uuid, p_profile jsonb, p_password text, p_topic text DEFAULT NULL,
  p_stay boolean DEFAULT false, p_utr text DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  admin uuid := private.my_admin();
  v_note text := nullif(trim(p_note), '');
  v_utr text := nullif(trim(p_utr), '');
  u public."User";
  s public."Student";
  ev public."Event";
  v_paise integer;
BEGIN
  IF length(v_note) > 200 THEN RAISE EXCEPTION 'At most 200 characters' USING ERRCODE = 'PT400', HINT = 'note'; END IF;
  IF v_utr IS NOT NULL AND v_utr !~ '^[0-9]{12}$' THEN RAISE EXCEPTION 'UTR is 12 digits' USING ERRCODE = 'PT400', HINT = 'utr'; END IF;
  SELECT * INTO u FROM public."User" WHERE "id" = p_user_id AND "role" = 'STUDENT' AND "createdAt" > now() - interval '10 minutes' FOR UPDATE;
  IF u IS NULL OR EXISTS (SELECT 1 FROM public."Student" WHERE "userId" = p_user_id) THEN
    RAISE EXCEPTION 'Account not found' USING ERRCODE = 'PT404';
  END IF;
  s := private.insert_student(p_user_id, p_profile);
  IF s."grade" >= 6 THEN -- same theme list as register_event
    IF p_topic IS NULL OR p_topic NOT IN ('Artificial Intelligence & Machine Learning', 'Robotics',
        'Smart Infrastructure & Engineering', 'Emerging Technology', 'IoT & Smart Systems', 'HealthTech & Bio-Innovation',
        'Climate & Sustainability', 'Social Innovation & Entrepreneurship', 'AgriTech & Food Innovation') THEN
      RAISE EXCEPTION 'Pick a theme from the list' USING ERRCODE = 'PT400', HINT = 'topic';
    END IF;
    SELECT * INTO ev FROM public."Event" WHERE "slug" = 'exhibition' FOR UPDATE;
    IF ev.capacity IS NOT NULL AND (SELECT count(*) FROM public."Registration" WHERE "eventId" = ev."id") >= ev.capacity THEN
      RAISE EXCEPTION 'The exhibition is full' USING ERRCODE = 'PT409';
    END IF;
    INSERT INTO public."Registration" ("eventId", "studentId", "topic") VALUES (ev."id", p_user_id, p_topic);
    UPDATE public."Student" SET "accommodation" = coalesce(p_stay, false) WHERE "userId" = p_user_id;
  END IF;
  v_paise := private.fee_paise(p_user_id);
  UPDATE public."Student" SET "feePaidAt" = now() WHERE "userId" = p_user_id;
  BEGIN
    INSERT INTO public."Payment" ("studentId", "amountPaise", "method", "status", "recordedById", "note", "utr")
    VALUES (p_user_id, v_paise, CASE WHEN v_utr IS NULL THEN 'OFFLINE' ELSE 'UPI' END::public."PaymentMethod", 'PAID', admin,
      coalesce(v_note, CASE WHEN v_utr IS NULL THEN 'cash at desk' ELSE 'offline form' END), v_utr);
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'UTR % is already used by another payment', v_utr USING ERRCODE = 'PT409', HINT = 'utr';
  END;
  PERFORM private.queue_mail(u."email", 'AVANTRA 2026: you are registered',
    format(E'%s is registered for AVANTRA 2026%s. Fee of ₹%s received (%s).\nAVANTRA ID: %s\n\nLog in at https://avantra.arithi.in/login\nEmail: %s\nPassword: %s\n\nPlease change the password after logging in (Settings, or "Forgot password").%s',
      u."name", CASE WHEN ev IS NOT NULL THEN ' and the Science Exhibition' ELSE '' END, v_paise / 100,
      coalesce('UPI ' || v_utr, 'cash at the desk'), s."avantraId", u."email", p_password,
      CASE WHEN ev IS NOT NULL THEN E'\n\nNext: open your dashboard and create your team (1 to 3 students), or join a friend''s team with their code.\nhttps://avantra.arithi.in/dashboard/teams' ELSE '' END));
  RETURN jsonb_build_object('avantraId', s."avantraId", 'qrToken', s."qrToken", 'name', u."name");
END $$;
REVOKE ALL ON FUNCTION public.admin_walk_in(uuid, jsonb, text, text, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_walk_in(uuid, jsonb, text, text, boolean, text, text) TO authenticated;
