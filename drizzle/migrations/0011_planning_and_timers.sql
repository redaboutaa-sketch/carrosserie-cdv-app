ALTER TABLE public.tasks
  ADD COLUMN planned_start timestamptz,
  ADD COLUMN planned_minutes integer NOT NULL DEFAULT 60,
  ADD COLUMN workstation text NOT NULL DEFAULT '',
  ADD COLUMN urgent boolean NOT NULL DEFAULT false,
  ADD COLUMN timer_started_at timestamptz,
  ADD COLUMN worked_seconds integer NOT NULL DEFAULT 0,
  ADD COLUMN overrun_notified boolean NOT NULL DEFAULT false;
ALTER TABLE public.tasks ADD CONSTRAINT tasks_planned_minutes_check CHECK (planned_minutes BETWEEN 15 AND 6000);
ALTER TABLE public.tasks ADD CONSTRAINT tasks_workstation_check CHECK (length(workstation) <= 80);
ALTER TABLE public.tasks DROP CONSTRAINT tasks_category_check;
ALTER TABLE public.tasks ADD CONSTRAINT tasks_category_check CHECK (category = ANY (ARRAY['Carrosserie','Peinture','Débosselage','Pare-brise','Mécanique','Service rapide']));
CREATE INDEX tasks_planned_start_idx ON public.tasks (planned_start);
CREATE INDEX tasks_running_timer_idx ON public.tasks (assignee_id) WHERE timer_started_at IS NOT NULL;

ALTER TABLE public.cases ADD COLUMN expected_return_date date;

ALTER TABLE public.company_settings
  ADD COLUMN opening_start time NOT NULL DEFAULT '08:00',
  ADD COLUMN opening_end time NOT NULL DEFAULT '18:00',
  ADD COLUMN break_start time,
  ADD COLUMN break_end time,
  ADD COLUMN workstations text[] NOT NULL DEFAULT '{}';

CREATE TABLE public.absences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'Congé' CHECK (kind IN ('Congé','Absence')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
CREATE INDEX absences_person_idx ON public.absences (person_id, start_date);
GRANT SELECT ON public.absences TO authenticated;
GRANT ALL ON public.absences TO service_role;
ALTER TABLE public.absences ENABLE ROW LEVEL SECURITY;
CREATE POLICY absences_office_read ON public.absences FOR SELECT TO authenticated USING ((SELECT public.is_office()));

CREATE FUNCTION public.tasks_timer() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'En cours de réparation' THEN
      IF NEW.assignee_id IS NOT NULL AND NEW.assignee_id = auth.uid() THEN NEW.timer_started_at := now(); END IF;
    ELSE
      NEW.timer_started_at := NULL;
    END IF;
  END IF;
  IF NEW.assignee_id IS DISTINCT FROM OLD.assignee_id THEN NEW.timer_started_at := NULL; END IF;
  IF OLD.timer_started_at IS NULL AND NEW.timer_started_at IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.tasks WHERE assignee_id = NEW.assignee_id AND id <> NEW.id AND timer_started_at IS NOT NULL) THEN
      RAISE EXCEPTION 'Mettez en pause ou terminez votre intervention en cours avant d’en commencer une autre';
    END IF;
  END IF;
  IF OLD.timer_started_at IS NOT NULL AND NEW.timer_started_at IS NULL THEN
    NEW.worked_seconds := OLD.worked_seconds + greatest(0, extract(epoch FROM now() - OLD.timer_started_at)::int);
    IF NOT NEW.overrun_notified AND NEW.worked_seconds > NEW.planned_minutes * 60 THEN
      NEW.overrun_notified := true;
      INSERT INTO public.notifications(case_id, title) VALUES (NEW.case_id, 'Temps prévu dépassé · ' || NEW.title);
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tasks_timer BEFORE UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.tasks_timer();

CREATE FUNCTION public.task_timer(p_id uuid, p_action text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t public.tasks;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_staff() THEN RAISE EXCEPTION 'Accès réservé aux collaborateurs autorisés'; END IF;
  SELECT * INTO t FROM public.tasks WHERE id = p_id FOR UPDATE;
  IF t.id IS NULL OR t.assignee_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Intervention non assignée'; END IF;
  IF EXISTS (SELECT 1 FROM public.cases WHERE id = t.case_id AND returned_at IS NOT NULL) THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
  IF t.status <> 'En cours de réparation' THEN RAISE EXCEPTION 'Commencez l’intervention avant d’utiliser le chronomètre'; END IF;
  IF p_action = 'pause' THEN
    IF t.timer_started_at IS NULL THEN RAISE EXCEPTION 'Le chronomètre est déjà en pause'; END IF;
    UPDATE public.tasks SET timer_started_at = NULL WHERE id = t.id;
    INSERT INTO public.events(case_id, actor_id, title) VALUES (t.case_id, auth.uid(), 'Pause · ' || t.title);
  ELSIF p_action = 'resume' THEN
    IF t.timer_started_at IS NOT NULL THEN RAISE EXCEPTION 'Le chronomètre tourne déjà'; END IF;
    UPDATE public.tasks SET timer_started_at = now() WHERE id = t.id;
    INSERT INTO public.events(case_id, actor_id, title) VALUES (t.case_id, auth.uid(), 'Reprise · ' || t.title);
  ELSE RAISE EXCEPTION 'Action inconnue'; END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.task_timer(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.task_timer(uuid, text) TO authenticated, service_role;

CREATE FUNCTION public.plan_task(p_id uuid, p_data jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t public.tasks; target uuid; start_at timestamptz; minutes int; label text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'; END IF;
  SELECT * INTO t FROM public.tasks WHERE id = p_id FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'Intervention introuvable'; END IF;
  PERFORM 1 FROM public.cases WHERE id = t.case_id AND returned_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
  target := CASE WHEN p_data ? 'assignee_id' THEN nullif(p_data->>'assignee_id','')::uuid ELSE t.assignee_id END;
  IF target IS NOT NULL AND target IS DISTINCT FROM t.assignee_id AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = target AND role = 'technicien') THEN
    RAISE EXCEPTION 'Choisissez un collaborateur avec le rôle technicien';
  END IF;
  start_at := CASE WHEN p_data ? 'planned_start' THEN nullif(p_data->>'planned_start','')::timestamptz ELSE t.planned_start END;
  minutes := coalesce(nullif(p_data->>'planned_minutes','')::int, t.planned_minutes);
  IF minutes < 15 OR minutes > 6000 THEN RAISE EXCEPTION 'Durée prévue invalide'; END IF;
  UPDATE public.tasks SET planned_start = start_at, planned_minutes = minutes, assignee_id = target,
    workstation = CASE WHEN p_data ? 'workstation' THEN left(trim(coalesce(p_data->>'workstation','')), 80) ELSE workstation END,
    urgent = CASE WHEN p_data ? 'urgent' THEN (p_data->>'urgent') = 'true' ELSE urgent END
  WHERE id = t.id;
  IF p_data ? 'expected_return_date' THEN
    UPDATE public.cases SET expected_return_date = nullif(p_data->>'expected_return_date','')::date WHERE id = t.case_id;
  END IF;
  label := CASE WHEN start_at IS NULL THEN 'Intervention retirée du planning · ' || t.title
    ELSE 'Intervention planifiée le ' || to_char(start_at AT TIME ZONE 'Europe/Paris', 'DD/MM à HH24:MI') || ' · ' || t.title END;
  IF target IS NOT NULL AND (target IS DISTINCT FROM t.assignee_id OR start_at IS DISTINCT FROM t.planned_start) THEN
    INSERT INTO public.notifications(case_id, recipient_id, title) VALUES (t.case_id, target, label);
  END IF;
  INSERT INTO public.events(case_id, actor_id, title) VALUES (t.case_id, auth.uid(), label);
END $$;
REVOKE EXECUTE ON FUNCTION public.plan_task(uuid, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.plan_task(uuid, jsonb) TO authenticated, service_role;

CREATE FUNCTION public.save_absence(p_data jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE result uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'Réservé au responsable'; END IF;
  IF (p_data->>'end_date')::date < (p_data->>'start_date')::date THEN RAISE EXCEPTION 'La date de fin précède la date de début'; END IF;
  INSERT INTO public.absences(person_id, kind, start_date, end_date, note, created_by)
  VALUES ((p_data->>'person_id')::uuid, coalesce(nullif(p_data->>'kind',''), 'Congé'), (p_data->>'start_date')::date, (p_data->>'end_date')::date, left(coalesce(p_data->>'note',''), 500), auth.uid())
  RETURNING id INTO result;
  RETURN result;
END $$;
REVOKE EXECUTE ON FUNCTION public.save_absence(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_absence(jsonb) TO authenticated, service_role;

CREATE FUNCTION public.delete_absence(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'Réservé au responsable'; END IF;
  DELETE FROM public.absences WHERE id = p_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.delete_absence(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.delete_absence(uuid) TO authenticated, service_role;

CREATE FUNCTION public.save_planning_settings(p_data jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE o_start time; o_end time; b_start time; b_end time; posts text[];
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'Réservé au responsable'; END IF;
  o_start := (p_data->>'opening_start')::time; o_end := (p_data->>'opening_end')::time;
  b_start := nullif(p_data->>'break_start','')::time; b_end := nullif(p_data->>'break_end','')::time;
  IF o_start IS NULL OR o_end IS NULL OR o_end <= o_start THEN RAISE EXCEPTION 'Horaires d’ouverture invalides'; END IF;
  IF (b_start IS NULL) <> (b_end IS NULL) OR (b_start IS NOT NULL AND (b_end <= b_start OR b_start < o_start OR b_end > o_end)) THEN RAISE EXCEPTION 'Pause invalide'; END IF;
  SELECT coalesce(array_agg(DISTINCT left(trim(x), 80)), '{}') INTO posts FROM regexp_split_to_table(coalesce(p_data->>'workstations',''), E'\n') x WHERE trim(x) <> '';
  IF cardinality(posts) > 30 THEN RAISE EXCEPTION 'Trop de postes de travail'; END IF;
  UPDATE public.company_settings SET opening_start = o_start, opening_end = o_end, break_start = b_start, break_end = b_end, workstations = posts, updated_by = auth.uid(), updated_at = now() WHERE id = 1;
END $$;
REVOKE EXECUTE ON FUNCTION public.save_planning_settings(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_planning_settings(jsonb) TO authenticated, service_role;