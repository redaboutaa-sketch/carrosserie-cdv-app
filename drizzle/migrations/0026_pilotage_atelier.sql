-- Pilotage de l'atelier : responsable et équipe du dossier, plusieurs techniciens par intervention, temps par personne, blocages,
-- dépendances, commentaires, notifications ciblées, dérogation de restitution. Ajouts uniquement : les statuts enregistrés ne changent
-- pas de nom (« À affecter », « En pause » et « Validée » se déduisent), l'ancienne version de l'application reste utilisable.

-- 1. Catégories administrables. Une catégorie utilisée n'est jamais supprimée, seulement masquée.
CREATE TABLE public.task_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 2 AND 60),
  position integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true
);
INSERT INTO public.task_categories(position, name, active) VALUES
  (1,'Diagnostic',true),(2,'Démontage',true),(3,'Débosselage',true),(4,'Réparation carrosserie',true),(5,'Remplacement de pièces',true),
  (6,'Préparation peinture',true),(7,'Peinture',true),(8,'Remontage',true),(9,'Intervention mécanique',true),(10,'Pare-brise',true),
  (11,'Service rapide',true),(12,'Nettoyage',true),(13,'Contrôle qualité',true),
  -- Anciens intitulés, remplacés par « Réparation carrosserie » et « Intervention mécanique » ; conservés pour l'existant.
  (90,'Carrosserie',false),(91,'Mécanique',false);
ALTER TABLE public.tasks DROP CONSTRAINT tasks_category_check;
ALTER TABLE public.tasks ADD CONSTRAINT tasks_category_fkey FOREIGN KEY (category) REFERENCES public.task_categories(name) ON UPDATE CASCADE;

-- 2. Nouvelles informations sur les interventions et les dossiers
ALTER TABLE public.tasks
  ADD COLUMN priority text NOT NULL DEFAULT 'normale' CHECK (priority IN ('basse','normale','haute','urgente')),
  ADD COLUMN due_date date,
  ADD COLUMN block_reason text NOT NULL DEFAULT '' CHECK (length(block_reason) <= 500),
  ADD COLUMN blocked_at timestamptz,
  ADD COLUMN finished_at timestamptz,
  ADD COLUMN validated_at timestamptz,
  ADD COLUMN validated_by uuid,
  ADD COLUMN damage_ids text[] NOT NULL DEFAULT '{}' CHECK (cardinality(damage_ids) <= 60),
  ADD COLUMN late_notified boolean NOT NULL DEFAULT false;
UPDATE public.tasks SET priority = 'urgente' WHERE urgent;
ALTER TABLE public.tasks DROP CONSTRAINT tasks_status_check;
ALTER TABLE public.tasks ADD CONSTRAINT tasks_status_check CHECK (status IN ('À faire','En attente de pièces','Bloquée','En cours de réparation','Terminée'));
ALTER TABLE public.cases
  ADD COLUMN manager_id uuid REFERENCES public.profiles(id),
  ADD COLUMN priority text NOT NULL DEFAULT 'normale' CHECK (priority IN ('basse','normale','haute','urgente')),
  ADD COLUMN return_override_reason text NOT NULL DEFAULT '' CHECK (length(return_override_reason) <= 1000),
  ADD COLUMN return_override_by uuid,
  ADD COLUMN return_override_at timestamptz;
ALTER TABLE public.notifications
  ADD COLUMN task_id uuid REFERENCES public.tasks(id) ON DELETE CASCADE,
  ADD COLUMN kind text NOT NULL DEFAULT 'info' CHECK (kind IN ('info','affectation','reaffectation','modification','blocage','fin','retard'));

CREATE TABLE public.case_members (
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  added_by uuid, added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (case_id, person_id)
);
-- Collaborateurs supplémentaires ; le technicien principal reste tasks.assignee_id. Chacun a son propre chronomètre.
CREATE TABLE public.task_members (
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  timer_started_at timestamptz,
  added_by uuid, added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, person_id)
);
CREATE TABLE public.task_dependencies (
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  depends_on uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, depends_on), CHECK (task_id <> depends_on)
);
CREATE TABLE public.task_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id),
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 2000),
  files text[] NOT NULL DEFAULT '{}' CHECK (cardinality(files) <= 10),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (btrim(body) <> '' OR cardinality(files) > 0)
);
-- Temps par personne : une ligne par période chronométrée ou par correction. tasks.worked_seconds en est le total.
CREATE TABLE public.task_time_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  person_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'chrono' CHECK (kind IN ('chrono','correction')),
  seconds integer NOT NULL,
  started_at timestamptz,
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 500),
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.task_time_log(task_id, person_id, seconds, reason) SELECT id, assignee_id, worked_seconds, 'Temps antérieur' FROM public.tasks WHERE worked_seconds > 0;
CREATE TABLE public.assignment_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  task_id uuid REFERENCES public.tasks(id) ON DELETE CASCADE,
  task_title text NOT NULL DEFAULT '',
  person_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  part text NOT NULL CHECK (part IN ('responsable','equipe','principal','renfort')),
  added boolean NOT NULL,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.notification_reads (
  notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (notification_id, user_id)
);
CREATE INDEX cases_manager_idx ON public.cases(manager_id);
CREATE INDEX case_members_person_idx ON public.case_members(person_id);
CREATE INDEX task_members_person_idx ON public.task_members(person_id);
CREATE INDEX task_dependencies_on_idx ON public.task_dependencies(depends_on);
CREATE INDEX task_comments_task_idx ON public.task_comments(task_id, created_at);
CREATE INDEX task_time_log_task_idx ON public.task_time_log(task_id, person_id);
CREATE INDEX assignment_log_case_idx ON public.assignment_log(case_id, id DESC);
CREATE INDEX notifications_task_idx ON public.notifications(task_id);
CREATE INDEX notifications_created_idx ON public.notifications(created_at DESC);
CREATE INDEX events_created_idx ON public.events(created_at DESC);

-- 3. Droits de lecture. Un technicien lit les dossiers où il intervient, dont il est responsable ou membre de l'équipe.
CREATE FUNCTION public.is_task_worker(p_task uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.is_technician(auth.uid()) AND (EXISTS(SELECT 1 FROM public.tasks WHERE id = p_task AND assignee_id = auth.uid())
    OR EXISTS(SELECT 1 FROM public.task_members WHERE task_id = p_task AND person_id = auth.uid()))
$$;
CREATE OR REPLACE FUNCTION public.can_read_case(c uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.is_supervisor() OR (public.is_staff() AND (
    EXISTS(SELECT 1 FROM public.tasks WHERE case_id = c AND assignee_id = auth.uid())
    OR EXISTS(SELECT 1 FROM public.task_members m JOIN public.tasks t ON t.id = m.task_id WHERE t.case_id = c AND m.person_id = auth.uid())
    OR EXISTS(SELECT 1 FROM public.cases WHERE id = c AND manager_id = auth.uid())
    OR EXISTS(SELECT 1 FROM public.case_members WHERE case_id = c AND person_id = auth.uid())))
$$;
DO $do$ DECLARE t text; rule text; BEGIN
  FOR t, rule IN SELECT * FROM (VALUES
    ('task_categories', '(SELECT public.is_staff())'),
    ('case_members', 'public.can_read_case(case_id)'),
    ('assignment_log', 'public.can_read_case(case_id)'),
    ('task_members', 'EXISTS(SELECT 1 FROM public.tasks t WHERE t.id = task_id)'),
    ('task_dependencies', 'EXISTS(SELECT 1 FROM public.tasks t WHERE t.id = task_id)'),
    ('task_comments', 'EXISTS(SELECT 1 FROM public.tasks t WHERE t.id = task_id)'),
    ('task_time_log', '(SELECT public.is_supervisor()) OR (person_id = (SELECT auth.uid()) AND (SELECT public.is_staff()))'),
    ('notification_reads', 'user_id = (SELECT auth.uid())')) v LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated, service_role', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated, service_role', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (%s)', t || '_read', t, rule);
  END LOOP;
END $do$;
ALTER POLICY part_requests_read ON public.part_requests USING (
  (SELECT public.is_supervisor()) OR ((SELECT public.is_staff()) AND (requested_by = (SELECT auth.uid()) OR public.is_task_worker(task_id))));

-- Comptes actifs proposés à l'affectation ; le rôle n'est communiqué qu'à l'encadrement et à l'accueil.
CREATE FUNCTION public.staff_directory() RETURNS TABLE(id uuid, role app_role, assignable boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT r.user_id, CASE WHEN public.is_supervisor() THEN r.role END, public.role_includes(r.role, 'technicien')
  FROM public.user_roles r WHERE public.is_staff() AND r.disabled_at IS NULL
$$;

-- 4. Chronomètres : une seule intervention en cours par personne, temps enregistré par personne
CREATE FUNCTION public.assert_timer_free(p_person uuid, p_task uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('cdv.timer.' || p_person));
  IF EXISTS(SELECT 1 FROM public.tasks WHERE assignee_id = p_person AND id <> p_task AND timer_started_at IS NOT NULL)
     OR EXISTS(SELECT 1 FROM public.task_members WHERE person_id = p_person AND task_id <> p_task AND timer_started_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Mettez en pause ou terminez votre intervention en cours avant d’en commencer une autre';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.tasks_timer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m record; secs integer;
BEGIN
  IF NEW.priority IS DISTINCT FROM OLD.priority THEN NEW.urgent := NEW.priority = 'urgente';
  ELSIF NEW.urgent IS DISTINCT FROM OLD.urgent THEN NEW.priority := CASE WHEN NEW.urgent THEN 'urgente' ELSE 'normale' END; END IF;
  IF (NEW.due_date, NEW.planned_start, NEW.planned_minutes) IS DISTINCT FROM (OLD.due_date, OLD.planned_start, OLD.planned_minutes) THEN NEW.late_notified := false; END IF;
  IF NEW.planned_minutes > OLD.planned_minutes THEN NEW.overrun_notified := false; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'En cours de réparation' THEN
      IF NEW.assignee_id IS NOT NULL AND NEW.assignee_id = auth.uid() THEN NEW.timer_started_at := now(); END IF;
    ELSE
      NEW.timer_started_at := NULL;
    END IF;
    NEW.finished_at := CASE WHEN NEW.status = 'Terminée' THEN now() END;
    IF NEW.status <> 'Terminée' THEN NEW.validated_at := NULL; NEW.validated_by := NULL; END IF;
    IF NEW.status IN ('Bloquée','En attente de pièces') THEN NEW.blocked_at := now(); ELSE NEW.blocked_at := NULL; NEW.block_reason := ''; END IF;
  END IF;
  IF NEW.assignee_id IS DISTINCT FROM OLD.assignee_id THEN NEW.timer_started_at := NULL; END IF;
  IF OLD.timer_started_at IS NULL AND NEW.timer_started_at IS NOT NULL THEN PERFORM public.assert_timer_free(NEW.assignee_id, NEW.id); END IF;
  IF OLD.timer_started_at IS NOT NULL AND NEW.timer_started_at IS NULL THEN
    secs := greatest(0, extract(epoch FROM now() - OLD.timer_started_at)::int);
    NEW.worked_seconds := NEW.worked_seconds + secs;
    INSERT INTO public.task_time_log(task_id, person_id, seconds, started_at, actor_id) VALUES (OLD.id, OLD.assignee_id, secs, OLD.timer_started_at, auth.uid());
  END IF;
  -- L'intervention s'arrête pour tout le monde
  IF OLD.status = 'En cours de réparation' AND NEW.status <> 'En cours de réparation' THEN
    FOR m IN SELECT * FROM public.task_members WHERE task_id = NEW.id AND timer_started_at IS NOT NULL FOR UPDATE LOOP
      secs := greatest(0, extract(epoch FROM now() - m.timer_started_at)::int);
      NEW.worked_seconds := NEW.worked_seconds + secs;
      INSERT INTO public.task_time_log(task_id, person_id, seconds, started_at, actor_id) VALUES (NEW.id, m.person_id, secs, m.timer_started_at, auth.uid());
      UPDATE public.task_members SET timer_started_at = NULL WHERE task_id = NEW.id AND person_id = m.person_id;
    END LOOP;
  END IF;
  IF NEW.worked_seconds > OLD.worked_seconds AND NOT NEW.overrun_notified AND NEW.worked_seconds > NEW.planned_minutes * 60 THEN
    NEW.overrun_notified := true;
    INSERT INTO public.notifications(case_id, task_id, kind, title) VALUES (NEW.case_id, NEW.id, 'retard', 'Temps prévu dépassé · ' || NEW.title);
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.tasks_insert() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF NEW.urgent THEN NEW.priority := 'urgente'; END IF;
  NEW.urgent := NEW.priority = 'urgente';
  RETURN NEW;
END $$;
CREATE TRIGGER tasks_insert BEFORE INSERT ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.tasks_insert();

CREATE FUNCTION public.stop_member_timer(p_task uuid, p_person uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_from timestamptz; secs integer;
BEGIN
  SELECT timer_started_at INTO v_from FROM public.task_members WHERE task_id = p_task AND person_id = p_person FOR UPDATE;
  IF v_from IS NULL THEN RETURN false; END IF;
  secs := greatest(0, extract(epoch FROM now() - v_from)::int);
  UPDATE public.task_members SET timer_started_at = NULL WHERE task_id = p_task AND person_id = p_person;
  INSERT INTO public.task_time_log(task_id, person_id, seconds, started_at, actor_id) VALUES (p_task, p_person, secs, v_from, auth.uid());
  UPDATE public.tasks SET worked_seconds = worked_seconds + secs WHERE id = p_task;
  RETURN true;
END $$;

-- Un compte désactivé ne laisse aucun chronomètre ouvert (déjà vrai pour le technicien principal).
CREATE FUNCTION public.stop_timers_of_disabled() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.stop_member_timer(task_id, person_id) FROM public.task_members WHERE person_id = NEW.user_id AND timer_started_at IS NOT NULL;
  RETURN NULL;
END $$;
CREATE TRIGGER stop_timers_of_disabled AFTER UPDATE OF disabled_at ON public.user_roles FOR EACH ROW
  WHEN (NEW.disabled_at IS NOT NULL AND OLD.disabled_at IS NULL) EXECUTE FUNCTION public.stop_timers_of_disabled();

-- 5. Notifications internes et journal
CREATE FUNCTION public.notify_people(p_case uuid, p_task uuid, p_kind text, p_title text, p_people uuid[]) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  INSERT INTO public.notifications(case_id, task_id, kind, title, recipient_id)
  SELECT p_case, p_task, p_kind, left(p_title, 400), x FROM (SELECT DISTINCT unnest(p_people) x) u WHERE x IS NOT NULL AND x IS DISTINCT FROM auth.uid()
$$;
-- Accueil et encadrement (destinataire vide), plus le responsable du dossier s'il est technicien.
CREATE FUNCTION public.notify_leads(p_case uuid, p_task uuid, p_kind text, p_title text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  INSERT INTO public.notifications(case_id, task_id, kind, title) VALUES (p_case, p_task, p_kind, left(p_title, 400));
  SELECT public.notify_people(p_case, p_task, p_kind, p_title, ARRAY(SELECT c.manager_id FROM public.cases c WHERE c.id = p_case AND public.is_technician(c.manager_id)));
$$;
CREATE FUNCTION public.task_people(p_task uuid) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT array_remove(array_agg(x), NULL) FROM (SELECT assignee_id x FROM public.tasks WHERE id = p_task UNION SELECT person_id FROM public.task_members WHERE task_id = p_task) u
$$;
CREATE FUNCTION public.log_assignee() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.assignee_id IS NOT NULL THEN
    INSERT INTO public.assignment_log(case_id, task_id, task_title, person_id, part, added, actor_id) VALUES (NEW.case_id, NEW.id, NEW.title, OLD.assignee_id, 'principal', false, auth.uid());
  END IF;
  IF NEW.assignee_id IS NOT NULL THEN
    INSERT INTO public.assignment_log(case_id, task_id, task_title, person_id, part, added, actor_id) VALUES (NEW.case_id, NEW.id, NEW.title, NEW.assignee_id, 'principal', true, auth.uid());
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER log_assignee_insert AFTER INSERT ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.log_assignee();
CREATE TRIGGER log_assignee_update AFTER UPDATE OF assignee_id ON public.tasks FOR EACH ROW WHEN (NEW.assignee_id IS DISTINCT FROM OLD.assignee_id) EXECUTE FUNCTION public.log_assignee();

-- 6. Dossier : responsable, équipe, priorité, restitution prévue
CREATE FUNCTION public.save_case_followup(p_case uuid, p_data jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.cases; v_manager uuid; v_priority text; v_date date; old_team uuid[]; team uuid[]; changes text[] := '{}'; about text; x uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_supervisor() THEN RAISE EXCEPTION 'Réservé à l’accueil et à l’encadrement'; END IF;
  SELECT * INTO c FROM public.cases WHERE id = p_case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF c.returned_at IS NOT NULL THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
  v_manager := CASE WHEN p_data ? 'manager_id' THEN nullif(p_data->>'manager_id', '')::uuid ELSE c.manager_id END;
  v_priority := coalesce(nullif(p_data->>'priority', ''), c.priority);
  v_date := CASE WHEN p_data ? 'expected_return_date' THEN nullif(p_data->>'expected_return_date', '')::date ELSE c.expected_return_date END;
  SELECT coalesce(array_agg(person_id), '{}') INTO old_team FROM public.case_members WHERE case_id = c.id;
  team := CASE WHEN p_data ? 'member_ids' THEN ARRAY(SELECT DISTINCT v::uuid FROM jsonb_array_elements_text(p_data->'member_ids') v) ELSE old_team END;
  team := array_remove(team, v_manager);
  IF (v_manager IS DISTINCT FROM c.manager_id OR NOT (team <@ old_team AND old_team <@ team)) AND NOT public.is_lead() THEN
    RAISE EXCEPTION 'L’affectation est réservée à l’administrateur et au chef d’atelier'; END IF;
  FOR x IN SELECT v FROM unnest(array_append(team, v_manager)) v WHERE v IS NOT NULL AND v IS DISTINCT FROM c.manager_id AND v <> ALL(old_team) LOOP
    IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = x AND disabled_at IS NULL) THEN RAISE EXCEPTION 'Choisissez un compte actif de l’équipe'; END IF;
  END LOOP;
  about := c.plate || ' · ' || c.brand || ' ' || c.model;
  UPDATE public.cases SET manager_id = v_manager, priority = v_priority, expected_return_date = v_date WHERE id = c.id;
  IF v_manager IS DISTINCT FROM c.manager_id THEN
    changes := changes || ('responsable : ' || coalesce((SELECT display_name FROM public.profiles WHERE id = v_manager), 'aucun'));
    IF c.manager_id IS NOT NULL THEN INSERT INTO public.assignment_log(case_id, person_id, part, added, actor_id) VALUES (c.id, c.manager_id, 'responsable', false, auth.uid()); END IF;
    IF v_manager IS NOT NULL THEN INSERT INTO public.assignment_log(case_id, person_id, part, added, actor_id) VALUES (c.id, v_manager, 'responsable', true, auth.uid()); END IF;
    PERFORM public.notify_people(c.id, NULL, 'affectation', 'Vous êtes responsable du dossier ' || about, ARRAY[v_manager]);
    PERFORM public.notify_people(c.id, NULL, 'reaffectation', 'Vous n’êtes plus responsable du dossier ' || about, ARRAY[c.manager_id]);
  END IF;
  IF NOT (team <@ old_team AND old_team <@ team) THEN
    changes := changes || 'équipe'::text;
    DELETE FROM public.case_members WHERE case_id = c.id AND person_id <> ALL(team);
    INSERT INTO public.case_members(case_id, person_id, added_by) SELECT c.id, v, auth.uid() FROM unnest(team) v ON CONFLICT DO NOTHING;
    INSERT INTO public.assignment_log(case_id, person_id, part, added, actor_id)
      SELECT c.id, v, 'equipe', v = ANY(team), auth.uid() FROM (SELECT unnest(team) EXCEPT SELECT unnest(old_team)) a(v)
      UNION ALL SELECT c.id, v, 'equipe', false, auth.uid() FROM (SELECT unnest(old_team) EXCEPT SELECT unnest(team)) r(v);
    PERFORM public.notify_people(c.id, NULL, 'affectation', 'Vous êtes affecté au véhicule ' || about, ARRAY(SELECT unnest(team) EXCEPT SELECT unnest(old_team)));
    PERFORM public.notify_people(c.id, NULL, 'reaffectation', 'Vous n’êtes plus affecté au véhicule ' || about, ARRAY(SELECT v FROM (SELECT unnest(old_team) EXCEPT SELECT unnest(team)) r(v) WHERE v IS DISTINCT FROM v_manager));
  END IF;
  IF v_priority <> c.priority THEN changes := changes || ('priorité ' || v_priority); END IF;
  IF v_date IS DISTINCT FROM c.expected_return_date THEN changes := changes || ('restitution prévue ' || coalesce('le ' || to_char(v_date, 'DD/MM/YYYY'), 'non fixée')); END IF;
  IF cardinality(changes) > 0 THEN INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), 'Suivi du dossier modifié · ' || array_to_string(changes, ', ')); END IF;
END $$;

-- 7. Intervention : création et modification. p_id vide = création dans p_case. Seules les clés présentes sont modifiées.
CREATE FUNCTION public.save_task(p_id uuid, p_case uuid, p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.cases; o public.tasks; t public.tasks; lead boolean := public.is_lead(); fresh boolean := p_id IS NULL;
  old_team uuid[] := '{}'; team uuid[]; old_deps uuid[] := '{}'; deps uuid[]; before uuid[]; after uuid[]; changes text[] := '{}'; x uuid; label text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_supervisor() THEN RAISE EXCEPTION 'Réservé à l’accueil et à l’encadrement'; END IF;
  IF NOT fresh THEN
    SELECT case_id INTO p_case FROM public.tasks WHERE id = p_id;
    IF p_case IS NULL THEN RAISE EXCEPTION 'Intervention introuvable'; END IF;
  END IF;
  SELECT * INTO c FROM public.cases WHERE id = p_case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF c.returned_at IS NOT NULL THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
  IF fresh THEN
    IF c.quote_validated_at IS NULL THEN RAISE EXCEPTION 'Validez le devis avant les interventions'; END IF;
    o.title := ''; o.description := ''; o.category := ''; o.priority := 'normale'; o.planned_minutes := 60; o.workstation := ''; o.damage_ids := '{}';
  ELSE
    SELECT * INTO o FROM public.tasks WHERE id = p_id FOR UPDATE;
    SELECT coalesce(array_agg(person_id), '{}') INTO old_team FROM public.task_members WHERE task_id = p_id;
    SELECT coalesce(array_agg(depends_on), '{}') INTO old_deps FROM public.task_dependencies WHERE task_id = p_id;
  END IF;
  t := o;
  IF p_data ? 'title' THEN t.title := btrim(p_data->>'title'); END IF;
  IF p_data ? 'description' THEN t.description := coalesce(p_data->>'description', ''); END IF;
  IF p_data ? 'category' THEN t.category := p_data->>'category'; END IF;
  IF p_data ? 'damage_ids' THEN t.damage_ids := ARRAY(SELECT left(v, 60) FROM jsonb_array_elements_text(p_data->'damage_ids') v); END IF;
  IF p_data ? 'assignee_id' THEN t.assignee_id := nullif(p_data->>'assignee_id', '')::uuid; END IF;
  IF p_data ? 'planned_start' THEN t.planned_start := nullif(p_data->>'planned_start', '')::timestamptz; END IF;
  IF p_data ? 'due_date' THEN t.due_date := nullif(p_data->>'due_date', '')::date; END IF;
  IF p_data ? 'workstation' THEN t.workstation := left(btrim(coalesce(p_data->>'workstation', '')), 80); END IF;
  t.planned_minutes := coalesce(nullif(p_data->>'planned_minutes', '')::int, t.planned_minutes);
  IF p_data ? 'priority' THEN t.priority := p_data->>'priority';
  ELSIF p_data ? 'urgent' AND ((p_data->>'urgent') = 'true') <> (t.priority = 'urgente') THEN t.priority := CASE WHEN (p_data->>'urgent') = 'true' THEN 'urgente' ELSE 'normale' END; END IF;
  team := CASE WHEN p_data ? 'member_ids' THEN ARRAY(SELECT DISTINCT v::uuid FROM jsonb_array_elements_text(p_data->'member_ids') v) ELSE old_team END;
  team := array_remove(team, t.assignee_id);
  deps := CASE WHEN p_data ? 'depends_on' THEN ARRAY(SELECT DISTINCT v::uuid FROM jsonb_array_elements_text(p_data->'depends_on') v) ELSE old_deps END;

  IF length(coalesce(t.title, '')) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'Renseignez l’intitulé de l’intervention'; END IF;
  IF t.planned_minutes NOT BETWEEN 15 AND 6000 THEN RAISE EXCEPTION 'Durée prévue invalide'; END IF;
  IF coalesce(t.priority, '') NOT IN ('basse','normale','haute','urgente') THEN RAISE EXCEPTION 'Priorité inconnue'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.task_categories WHERE name = t.category) THEN RAISE EXCEPTION 'Choisissez une catégorie de la liste'; END IF;
  IF NOT lead THEN
    IF t.assignee_id IS DISTINCT FROM o.assignee_id OR NOT (team <@ old_team AND old_team <@ team) THEN
      RAISE EXCEPTION 'L’affectation est réservée à l’administrateur et au chef d’atelier'; END IF;
    IF NOT fresh AND ((t.title, t.description, t.category, t.damage_ids) IS DISTINCT FROM (o.title, o.description, o.category, o.damage_ids) OR NOT (deps <@ old_deps AND old_deps <@ deps)) THEN
      RAISE EXCEPTION 'La modification d’une intervention est réservée à l’administrateur et au chef d’atelier'; END IF;
  END IF;
  FOR x IN SELECT v FROM unnest(array_append(team, t.assignee_id)) v WHERE v IS NOT NULL AND v IS DISTINCT FROM o.assignee_id AND v <> ALL(old_team) LOOP
    IF NOT public.is_technician(x) THEN RAISE EXCEPTION 'Choisissez un mécanicien, un carrossier ou un peintre actif'; END IF;
  END LOOP;
  IF t.assignee_id IS NULL AND cardinality(team) > 0 THEN RAISE EXCEPTION 'Choisissez un technicien principal, ou retirez aussi les collaborateurs supplémentaires'; END IF;
  IF EXISTS(SELECT 1 FROM unnest(deps) d WHERE NOT EXISTS(SELECT 1 FROM public.tasks WHERE id = d AND case_id = c.id)) THEN RAISE EXCEPTION 'Une intervention ne peut dépendre que d’une intervention du même dossier'; END IF;

  before := array_remove(array_append(old_team, o.assignee_id), NULL);
  IF fresh THEN
    INSERT INTO public.tasks(case_id, title, description, category, assignee_id, priority, planned_start, planned_minutes, due_date, workstation, damage_ids)
    VALUES (c.id, t.title, t.description, t.category, t.assignee_id, t.priority, t.planned_start, t.planned_minutes, t.due_date, t.workstation, t.damage_ids) RETURNING * INTO t;
    -- Un travail supplémentaire annule le contrôle qualité et une éventuelle dérogation : ils portaient sur l'état précédent.
    UPDATE public.cases SET quality_checked_at = NULL, quality_checked_by = NULL, return_override_reason = '', return_override_by = NULL, return_override_at = NULL
      WHERE id = c.id AND (quality_checked_at IS NOT NULL OR return_override_at IS NOT NULL);
  ELSE
    -- Une personne qui passe de renfort à principale garde le temps déjà fait.
    PERFORM public.stop_member_timer(t.id, m.person_id) FROM public.task_members m WHERE m.task_id = t.id AND m.person_id <> ALL(team);
    UPDATE public.tasks SET title = t.title, description = t.description, category = t.category, assignee_id = t.assignee_id, priority = t.priority,
      planned_start = t.planned_start, planned_minutes = t.planned_minutes, due_date = t.due_date, workstation = t.workstation, damage_ids = t.damage_ids WHERE id = t.id;
  END IF;

  DELETE FROM public.task_members WHERE task_id = t.id AND person_id <> ALL(team);
  INSERT INTO public.task_members(task_id, person_id, added_by) SELECT t.id, v, auth.uid() FROM unnest(team) v ON CONFLICT DO NOTHING;
  INSERT INTO public.assignment_log(case_id, task_id, task_title, person_id, part, added, actor_id)
    SELECT c.id, t.id, t.title, v, 'renfort', false, auth.uid() FROM (SELECT unnest(old_team) EXCEPT SELECT unnest(team)) r(v)
    UNION ALL SELECT c.id, t.id, t.title, v, 'renfort', true, auth.uid() FROM (SELECT unnest(team) EXCEPT SELECT unnest(old_team)) a(v);
  DELETE FROM public.task_dependencies WHERE task_id = t.id AND depends_on <> ALL(deps);
  INSERT INTO public.task_dependencies(task_id, depends_on) SELECT t.id, v FROM unnest(deps) v WHERE v <> t.id ON CONFLICT DO NOTHING;
  IF EXISTS(WITH RECURSIVE r(id) AS (SELECT depends_on FROM public.task_dependencies WHERE task_id = t.id
      UNION SELECT d.depends_on FROM public.task_dependencies d JOIN r ON d.task_id = r.id) SELECT 1 FROM r WHERE id = t.id) THEN
    RAISE EXCEPTION 'Ces interventions s’attendent mutuellement'; END IF;

  after := array_remove(array_append(team, t.assignee_id), NULL);
  IF t.planned_start IS DISTINCT FROM o.planned_start THEN changes := changes || 'date'::text; END IF;
  IF t.due_date IS DISTINCT FROM o.due_date THEN changes := changes || 'échéance'::text; END IF;
  IF t.planned_minutes <> o.planned_minutes THEN changes := changes || 'durée'::text; END IF;
  IF t.priority <> o.priority THEN changes := changes || ('priorité ' || t.priority); END IF;
  IF t.workstation <> o.workstation THEN changes := changes || 'poste'::text; END IF;
  IF (t.title, t.description, t.category) IS DISTINCT FROM (o.title, o.description, o.category) THEN changes := changes || 'travail demandé'::text; END IF;
  IF NOT (deps <@ old_deps AND old_deps <@ deps) THEN changes := changes || 'ordre des travaux'::text; END IF;
  IF t.damage_ids IS DISTINCT FROM o.damage_ids THEN changes := changes || 'dommages associés'::text; END IF;
  label := t.title || ' · ' || c.plate || CASE WHEN t.planned_start IS NOT NULL THEN ' · le ' || to_char(t.planned_start AT TIME ZONE 'Europe/Paris', 'DD/MM à HH24:MI') ELSE '' END;

  PERFORM public.notify_people(c.id, t.id, CASE WHEN o.assignee_id IS NOT NULL AND t.assignee_id IS DISTINCT FROM o.assignee_id THEN 'reaffectation' ELSE 'affectation' END,
    CASE WHEN o.assignee_id IS NOT NULL AND t.assignee_id IS DISTINCT FROM o.assignee_id THEN 'Intervention réaffectée à vous · ' ELSE 'Nouvelle intervention pour vous · ' END || label,
    ARRAY(SELECT unnest(after) EXCEPT SELECT unnest(before)));
  PERFORM public.notify_people(c.id, t.id, 'reaffectation', 'Intervention retirée de votre liste · ' || t.title || ' · ' || c.plate, ARRAY(SELECT unnest(before) EXCEPT SELECT unnest(after)));
  IF t.assignee_id IS NULL AND (fresh OR o.assignee_id IS NOT NULL) THEN PERFORM public.notify_leads(c.id, t.id, 'affectation', 'Intervention à affecter · ' || t.title || ' · ' || c.plate); END IF;
  IF NOT fresh AND cardinality(changes) > 0 THEN
    PERFORM public.notify_people(c.id, t.id, 'modification', 'Intervention modifiée (' || array_to_string(changes, ', ') || ') · ' || label, ARRAY(SELECT unnest(after) INTERSECT SELECT unnest(before)));
  END IF;

  IF fresh THEN INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), 'Intervention ajoutée · ' || t.title); END IF;
  IF NOT (before <@ after AND after <@ before) OR t.assignee_id IS DISTINCT FROM o.assignee_id THEN
    INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), 'Affectation · ' || t.title || ' · '
      || coalesce((SELECT string_agg(p.display_name, ', ' ORDER BY p.id = t.assignee_id DESC, p.display_name) FROM public.profiles p WHERE p.id = ANY(after)), 'à affecter'));
  END IF;
  IF NOT fresh AND cardinality(changes) > 0 THEN
    INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), CASE
      WHEN t.planned_start IS NULL AND o.planned_start IS NOT NULL THEN 'Intervention retirée du planning · ' || t.title
      ELSE 'Intervention modifiée (' || array_to_string(changes, ', ') || ') · ' || label END);
  END IF;
  RETURN t.id;
END $$;

-- Anciennes fonctions conservées, même comportement, une seule logique.
CREATE OR REPLACE FUNCTION public.edit_task(p_id uuid, p_data jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_lead() THEN RAISE EXCEPTION 'L’affectation est réservée à l’administrateur et au chef d’atelier'; END IF;
  PERFORM public.save_task(p_id, NULL, jsonb_build_object('assignee_id', coalesce(p_data->>'assignee_id', ''))
    || CASE WHEN p_data->>'description' IS NOT NULL THEN jsonb_build_object('description', p_data->>'description') ELSE '{}' END);
END $$;
CREATE OR REPLACE FUNCTION public.plan_task(p_id uuid, p_data jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF p_id IS NULL THEN RAISE EXCEPTION 'Intervention introuvable'; END IF;
  PERFORM public.save_task(p_id, NULL, (SELECT coalesce(jsonb_object_agg(key, value), '{}') FROM jsonb_each(p_data)
    WHERE key IN ('assignee_id','planned_start','planned_minutes','workstation','urgent','priority','due_date')));
  IF p_data ? 'expected_return_date' THEN
    PERFORM public.save_case_followup((SELECT case_id FROM public.tasks WHERE id = p_id), jsonb_build_object('expected_return_date', p_data->>'expected_return_date'));
  END IF;
END $$;

-- 8. Actions sur le dossier : mêmes règles qu'avant, étendues aux renforts, aux blocages, aux dépendances et à la dérogation.
DO $do$
DECLARE p record; d text;
BEGIN
  FOR p IN SELECT * FROM (VALUES
    (1,'public.case_action(text,uuid,jsonb)', $g$  IF c.quote_validated_at IS NULL THEN RAISE EXCEPTION 'Validez le devis avant les interventions'; END IF;
  IF nullif(p_data->>'assignee_id','') IS NOT NULL THEN
   IF NOT public.is_lead() THEN RAISE EXCEPTION 'L’affectation est réservée à l’administrateur et au chef d’atelier'; END IF;
   IF NOT public.is_technician((p_data->>'assignee_id')::uuid) THEN RAISE EXCEPTION 'Choisissez un mécanicien, un carrossier ou un peintre actif'; END IF;
  END IF;
  INSERT INTO public.tasks(case_id,title,description,category,assignee_id) VALUES(c.id,p_data->>'title',coalesce(p_data->>'description',''),p_data->>'category',nullif(p_data->>'assignee_id','')::uuid);
  INSERT INTO public.notifications(case_id,recipient_id,title) VALUES(c.id,nullif(p_data->>'assignee_id','')::uuid,'Nouvelle intervention assignée · '||(p_data->>'title'));
  label:='Intervention ajoutée · '||(p_data->>'title');
  UPDATE public.cases SET quality_checked_at=NULL,quality_checked_by=NULL WHERE id=c.id AND quality_checked_at IS NOT NULL;$g$,
     $g$  PERFORM public.save_task(NULL,c.id,p_data);
  RETURN c.id;$g$),
    (2,'public.case_action(text,uuid,jsonb)', $g$  IF NOT public.is_lead() AND (t.assignee_id IS DISTINCT FROM auth.uid() OR NOT public.has_role(auth.uid(),'technicien')) THEN RAISE EXCEPTION 'Intervention non assignée'; END IF;$g$,
     $g$  IF NOT public.is_lead() THEN
   IF NOT public.is_task_worker(t.id) THEN RAISE EXCEPTION 'Intervention non assignée'; END IF;
   IF t.validated_at IS NOT NULL THEN RAISE EXCEPTION 'Cette intervention est validée : seul le chef d’atelier peut la rouvrir'; END IF;
   IF p_data->>'status' IN ('Terminée','À faire') AND t.assignee_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Seul le technicien principal ou le chef d’atelier peut terminer l’intervention'; END IF;
   IF p_data->>'status' IN ('En cours de réparation','Terminée') AND t.status IS DISTINCT FROM p_data->>'status' AND EXISTS(SELECT 1 FROM public.task_dependencies d JOIN public.tasks b ON b.id=d.depends_on WHERE d.task_id=t.id AND b.status<>'Terminée') THEN
    RAISE EXCEPTION 'À faire avant : %', (SELECT string_agg(b.title,', ') FROM public.task_dependencies d JOIN public.tasks b ON b.id=d.depends_on WHERE d.task_id=t.id AND b.status<>'Terminée'); END IF;
  END IF;
  IF p_data->>'status'='Bloquée' AND length(btrim(coalesce(p_data->>'block_reason','')))<3 THEN RAISE EXCEPTION 'Indiquez le motif du blocage'; END IF;$g$),
    (3,'public.case_action(text,uuid,jsonb)', $g$notes=coalesce(p_data->>'notes','') WHERE id=t.id;
  label:=t.title||' · '||(p_data->>'status');$g$,
     $g$notes=coalesce(p_data->>'notes','') WHERE id=t.id;
  IF p_data->>'status' IN ('Bloquée','En attente de pièces') AND p_data ? 'block_reason' THEN UPDATE public.tasks SET block_reason=left(btrim(p_data->>'block_reason'),500) WHERE id=t.id; END IF;
  label:=t.title||' · '||(p_data->>'status')||CASE WHEN p_data->>'status' IN ('Bloquée','En attente de pièces') THEN coalesce(' · '||nullif(btrim(p_data->>'block_reason'),''),'') ELSE '' END;$g$),
    (4,'public.case_action(text,uuid,jsonb)', $g$  IF p_data->>'status' IN ('En attente de pièces','Terminée') AND t.status IS DISTINCT FROM p_data->>'status' THEN INSERT INTO public.notifications(case_id,title) VALUES(c.id,label); END IF;$g$,
     $g$  IF p_data->>'status' IN ('En attente de pièces','Bloquée','Terminée') AND t.status IS DISTINCT FROM p_data->>'status' THEN
   PERFORM public.notify_leads(c.id,t.id,CASE WHEN p_data->>'status'='Terminée' THEN 'fin' ELSE 'blocage' END,label||' · '||c.plate);
   PERFORM public.notify_people(c.id,t.id,CASE WHEN p_data->>'status'='Terminée' THEN 'fin' ELSE 'blocage' END,label||' · '||c.plate,public.task_people(t.id));
  END IF;$g$),
    (5,'public.case_action(text,uuid,jsonb)', $g$  IF c.quote_validated_at IS NULL OR NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id) OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>'Terminée') THEN RAISE EXCEPTION 'Toutes les interventions doivent être terminées'; END IF;
  IF c.quality_checked_at IS NULL THEN RAISE EXCEPTION 'Le contrôle qualité doit être validé par le responsable avant la restitution'; END IF;
  UPDATE public.cases SET returned_at=now() WHERE id=c.id; label:='Véhicule restitué au client';$g$,
     $g$  IF c.quote_validated_at IS NULL OR (c.return_override_at IS NULL AND (NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id) OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>'Terminée'))) THEN RAISE EXCEPTION 'Toutes les interventions doivent être terminées'; END IF;
  IF c.quality_checked_at IS NULL AND c.return_override_at IS NULL THEN RAISE EXCEPTION 'Le contrôle qualité doit être validé par le responsable avant la restitution'; END IF;
  UPDATE public.tasks SET timer_started_at=NULL WHERE case_id=c.id AND timer_started_at IS NOT NULL;
  PERFORM public.stop_member_timer(m.task_id,m.person_id) FROM public.task_members m JOIN public.tasks x ON x.id=m.task_id WHERE x.case_id=c.id AND m.timer_started_at IS NOT NULL;
  UPDATE public.cases SET returned_at=now() WHERE id=c.id;
  label:='Véhicule restitué au client'||CASE WHEN c.return_override_at IS NOT NULL THEN ' · par dérogation : '||c.return_override_reason ELSE '' END;$g$),
    (6,'public.case_action(text,uuid,jsonb)', $g$quality_notes=left(coalesce(p_data->>'notes',''),2000) WHERE id=c.id;$g$,
     $g$quality_notes=left(coalesce(p_data->>'notes',''),2000) WHERE id=c.id;
  UPDATE public.tasks SET validated_at=now(),validated_by=auth.uid() WHERE case_id=c.id AND validated_at IS NULL;$g$),
    (7,'public.save_part_request(jsonb)', $g$t.assignee_id IS DISTINCT FROM auth.uid()$g$, $g$NOT public.is_task_worker(t.id)$g$),
    (8,'public.part_request_action(uuid,text,jsonb)', $g$(t.assignee_id IS DISTINCT FROM auth.uid() OR r.requested_by$g$, $g$(NOT public.is_task_worker(t.id) OR r.requested_by$g$),
    -- Rentabilité : le coût horaire de chacun s'applique au temps qu'il a réellement passé. Le reste non détaillé revient au technicien principal.
    (9,'public.profitability_report(date,date)', $g$    SELECT t.case_id, t.assignee_id, t.status, t.planned_minutes,
      t.worked_seconds + CASE WHEN t.timer_started_at IS NULL THEN 0 ELSE greatest(0, floor(extract(epoch FROM now() - t.timer_started_at)))::int END AS secs,
      (SELECT lc.hourly_cost FROM public.labor_costs lc
        WHERE lc.person_id = t.assignee_id$g$,
     $g$    SELECT t.case_id, w.person_id AS assignee_id, t.status, CASE WHEN w.n = 1 THEN t.planned_minutes ELSE 0 END AS planned_minutes, w.secs, w.n = 1 AND w.total = 0 AS untimed,
      (SELECT lc.hourly_cost FROM public.labor_costs lc
        WHERE lc.person_id = w.person_id$g$),
    (10,'public.profitability_report(date,date)', $g$    FROM public.tasks t JOIN public.cases c ON c.id = t.case_id
    WHERE t.case_id IN (SELECT case_id FROM ids)$g$,
     $g$    FROM public.tasks t JOIN public.cases c ON c.id = t.case_id
    CROSS JOIN LATERAL (SELECT u.person_id, sum(u.secs)::int AS secs, row_number() OVER (ORDER BY u.person_id) AS n, (sum(sum(u.secs)) OVER ())::int AS total FROM (
        SELECT l.person_id, l.seconds AS secs FROM public.task_time_log l WHERE l.task_id = t.id
        UNION ALL SELECT t.assignee_id, t.worked_seconds - (SELECT coalesce(sum(l.seconds), 0) FROM public.task_time_log l WHERE l.task_id = t.id)
          + CASE WHEN t.timer_started_at IS NULL THEN 0 ELSE greatest(0, floor(extract(epoch FROM now() - t.timer_started_at)))::int END
        UNION ALL SELECT m.person_id, greatest(0, floor(extract(epoch FROM now() - m.timer_started_at)))::int FROM public.task_members m WHERE m.task_id = t.id AND m.timer_started_at IS NOT NULL
      ) u GROUP BY u.person_id) w
    WHERE t.case_id IN (SELECT case_id FROM ids)$g$),
    (11,'public.profitability_report(date,date)', $g$FILTER (WHERE status = 'Terminée' AND secs = 0)$g$, $g$FILTER (WHERE status = 'Terminée' AND untimed)$g$),
    (12,'public.search_cases(text,text,text,uuid,date,integer,integer)', $g$THEN 'En attente de pièces'$g$, $g$THEN 'En attente de pièces'
        WHEN EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id=c.id AND t.status='Bloquée') THEN 'Bloqué'$g$),
    (13,'public.search_cases(text,text,text,uuid,date,integer,integer)', $g$EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id=v.id AND t.assignee_id=p_technician)$g$,
     $g$v.manager_id=p_technician OR EXISTS(SELECT 1 FROM public.case_members m WHERE m.case_id=v.id AND m.person_id=p_technician)
        OR EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id=v.id AND (t.assignee_id=p_technician OR EXISTS(SELECT 1 FROM public.task_members m WHERE m.task_id=t.id AND m.person_id=p_technician)))$g$)
  ) v(n, fn, old, new) ORDER BY n LOOP
    d := pg_get_functiondef(p.fn::regprocedure);
    IF position(p.old IN d) = 0 THEN RAISE EXCEPTION 'Texte % introuvable dans %', p.n, p.fn; END IF;
    EXECUTE replace(d, p.old, p.new);
  END LOOP;
END $do$;

-- 9. Actions du technicien et du chef d'atelier sur une intervention
CREATE FUNCTION public.task_action(p_id uuid, p_action text, p_data jsonb DEFAULT '{}'::jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t public.tasks; c public.cases; lead boolean := public.is_lead(); me uuid := auth.uid(); helper boolean; v_reason text := btrim(coalesce(p_data->>'reason', '')); stopped boolean := false; keep jsonb;
BEGIN
  SELECT * INTO t FROM public.tasks WHERE id = p_id;
  IF me IS NULL OR t.id IS NULL OR NOT (lead OR public.is_task_worker(p_id)) THEN RAISE EXCEPTION 'Intervention non assignée'; END IF;
  SELECT * INTO c FROM public.cases WHERE id = t.case_id FOR UPDATE;
  SELECT * INTO t FROM public.tasks WHERE id = p_id FOR UPDATE;
  IF c.returned_at IS NOT NULL THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
  helper := EXISTS(SELECT 1 FROM public.task_members WHERE task_id = t.id AND person_id = me);
  keep := jsonb_build_object('part', t.part, 'delivery_date', coalesce(t.delivery_date::text, ''), 'notes', t.notes);
  CASE p_action
  WHEN 'start' THEN
    IF t.assignee_id IS NULL THEN RAISE EXCEPTION 'Affectez d’abord un technicien'; END IF;
    IF t.status = 'Terminée' THEN RAISE EXCEPTION 'Cette intervention est terminée'; END IF;
    IF t.status <> 'En cours de réparation' THEN PERFORM public.case_action('task_status', t.id, keep || '{"status":"En cours de réparation"}');
    ELSE INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, me, 'Reprise · ' || t.title); END IF;
    IF helper THEN
      IF EXISTS(SELECT 1 FROM public.task_members WHERE task_id = t.id AND person_id = me AND timer_started_at IS NOT NULL) THEN RAISE EXCEPTION 'Le chronomètre tourne déjà'; END IF;
      PERFORM public.assert_timer_free(me, t.id);
      UPDATE public.task_members SET timer_started_at = now() WHERE task_id = t.id AND person_id = me;
    ELSIF t.timer_started_at IS NOT NULL THEN RAISE EXCEPTION 'Le chronomètre tourne déjà';
    ELSE UPDATE public.tasks SET timer_started_at = now() WHERE id = t.id AND timer_started_at IS NULL; END IF;
  WHEN 'pause' THEN
    IF helper THEN stopped := public.stop_member_timer(t.id, me);
    ELSE
      stopped := t.timer_started_at IS NOT NULL;
      UPDATE public.tasks SET timer_started_at = NULL WHERE id = t.id AND timer_started_at IS NOT NULL;
      -- Le chef d'atelier met toute l'équipe en pause
      IF t.assignee_id IS DISTINCT FROM me THEN
        stopped := stopped OR EXISTS(SELECT 1 FROM public.task_members WHERE task_id = t.id AND timer_started_at IS NOT NULL);
        PERFORM public.stop_member_timer(task_id, person_id) FROM public.task_members WHERE task_id = t.id AND timer_started_at IS NOT NULL;
      END IF;
    END IF;
    IF NOT stopped THEN RAISE EXCEPTION 'Le chronomètre est déjà en pause'; END IF;
    INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, me, 'Pause · ' || t.title);
  WHEN 'block' THEN
    IF t.status = 'Terminée' THEN RAISE EXCEPTION 'Cette intervention est terminée'; END IF;
    IF length(v_reason) < 3 THEN RAISE EXCEPTION 'Indiquez le motif du blocage'; END IF;
    PERFORM public.case_action('task_status', t.id, keep || jsonb_build_object('status', CASE WHEN p_data->>'parts' = 'true' THEN 'En attente de pièces' ELSE 'Bloquée' END, 'block_reason', v_reason)
      || CASE WHEN p_data->>'parts' = 'true' THEN jsonb_build_object('part', left(v_reason, 300)) ELSE '{}' END);
  WHEN 'finish' THEN
    IF t.status = 'Terminée' THEN RAISE EXCEPTION 'Cette intervention est déjà terminée'; END IF;
    PERFORM public.case_action('task_status', t.id, keep || '{"status":"Terminée"}');
  WHEN 'validate' THEN
    IF NOT lead THEN RAISE EXCEPTION 'La validation est réservée à l’administrateur et au chef d’atelier'; END IF;
    IF t.status <> 'Terminée' OR t.validated_at IS NOT NULL THEN RAISE EXCEPTION 'Seule une intervention terminée peut être validée'; END IF;
    UPDATE public.tasks SET validated_at = now(), validated_by = me WHERE id = t.id;
    INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, me, t.title || ' · Validée');
  WHEN 'reopen' THEN
    IF NOT lead THEN RAISE EXCEPTION 'La réouverture est réservée à l’administrateur et au chef d’atelier'; END IF;
    IF t.status <> 'Terminée' THEN RAISE EXCEPTION 'Cette intervention n’est pas terminée'; END IF;
    IF length(v_reason) < 3 THEN RAISE EXCEPTION 'Indiquez ce qui reste à faire'; END IF;
    PERFORM public.case_action('task_status', t.id, keep || '{"status":"À faire"}');
    INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, me, 'Intervention rouverte · ' || t.title || ' · ' || left(v_reason, 500));
    PERFORM public.notify_people(c.id, t.id, 'modification', 'Intervention à reprendre · ' || t.title || ' · ' || c.plate || ' · ' || left(v_reason, 200), public.task_people(t.id));
  ELSE RAISE EXCEPTION 'Action inconnue'; END CASE;
  RETURN c.id;
END $$;

-- 10. Commentaires et pièces jointes : fichiers dans le bucket privé « dossiers », sous <dossier>/interventions/<intervention>/
CREATE FUNCTION public.add_task_comment(p_task uuid, p_body text, p_files text[] DEFAULT '{}') RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t public.tasks; result uuid; f text;
BEGIN
  SELECT * INTO t FROM public.tasks WHERE id = p_task;
  IF auth.uid() IS NULL OR t.id IS NULL OR NOT (public.is_supervisor() OR public.is_task_worker(p_task)) THEN RAISE EXCEPTION 'Intervention non assignée'; END IF;
  IF EXISTS(SELECT 1 FROM public.cases WHERE id = t.case_id AND returned_at IS NOT NULL) THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
  IF btrim(coalesce(p_body, '')) = '' AND cardinality(coalesce(p_files, '{}')) = 0 THEN RAISE EXCEPTION 'Écrivez un commentaire ou ajoutez une photo'; END IF;
  FOREACH f IN ARRAY coalesce(p_files, '{}') LOOP
    IF f NOT LIKE t.case_id || '/interventions/' || t.id || '/%' OR f !~ '^[^/]+/interventions/[^/]+/[A-Za-z0-9._-]+\.(jpg|png|webp|pdf)$'
       OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id = 'dossiers' AND name = f) THEN RAISE EXCEPTION 'Fichier introuvable'; END IF;
  END LOOP;
  INSERT INTO public.task_comments(task_id, author_id, body, files) VALUES (t.id, auth.uid(), btrim(coalesce(p_body, '')), coalesce(p_files, '{}')) RETURNING id INTO result;
  INSERT INTO public.events(case_id, actor_id, title) VALUES (t.case_id, auth.uid(), CASE WHEN cardinality(coalesce(p_files, '{}')) > 0 THEN 'Photo ou document ajouté · ' ELSE 'Commentaire ajouté · ' END || t.title);
  RETURN result;
END $$;

-- 11. Correction du temps d'une personne : motif obligatoire, écart conservé dans le journal des temps
CREATE FUNCTION public.correct_task_time(p_task uuid, p_person uuid, p_minutes integer, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t public.tasks; cur integer; delta integer; v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_lead() THEN RAISE EXCEPTION 'La correction du temps est réservée à l’administrateur et au chef d’atelier'; END IF;
  SELECT * INTO t FROM public.tasks WHERE id = p_task FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'Intervention introuvable'; END IF;
  IF p_minutes IS NULL OR p_minutes NOT BETWEEN 0 AND 60000 THEN RAISE EXCEPTION 'Temps invalide'; END IF;
  IF length(v_reason) < 3 THEN RAISE EXCEPTION 'Indiquez le motif de la correction'; END IF;
  IF p_person IS NULL OR NOT (p_person = ANY(coalesce(public.task_people(t.id), '{}')) OR EXISTS(SELECT 1 FROM public.task_time_log WHERE task_id = t.id AND person_id = p_person)) THEN
    RAISE EXCEPTION 'Cette personne n’est pas affectée à l’intervention'; END IF;
  IF (t.assignee_id = p_person AND t.timer_started_at IS NOT NULL) OR EXISTS(SELECT 1 FROM public.task_members WHERE task_id = t.id AND person_id = p_person AND timer_started_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Mettez d’abord le chronomètre en pause'; END IF;
  SELECT coalesce(sum(seconds), 0) INTO cur FROM public.task_time_log WHERE task_id = t.id AND person_id = p_person;
  delta := p_minutes * 60 - cur;
  IF delta = 0 THEN RETURN; END IF;
  INSERT INTO public.task_time_log(task_id, person_id, kind, seconds, reason, actor_id) VALUES (t.id, p_person, 'correction', delta, left(v_reason, 500), auth.uid());
  UPDATE public.tasks SET worked_seconds = greatest(0, worked_seconds + delta) WHERE id = t.id;
  INSERT INTO public.events(case_id, actor_id, title) VALUES (t.case_id, auth.uid(), 'Temps corrigé · ' || t.title || ' · ' || (SELECT display_name FROM public.profiles WHERE id = p_person)
    || ' : ' || round(cur / 60.0) || ' → ' || p_minutes || ' min · ' || left(v_reason, 300));
END $$;

-- 12. Dérogation : restitution autorisée malgré des travaux ouverts. Réservée à l'administration, qui valide déjà le contrôle qualité.
CREATE FUNCTION public.authorize_return(p_case uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.cases; v_reason text := btrim(coalesce(p_reason, '')); n integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'La dérogation est réservée à l’administrateur'; END IF;
  SELECT * INTO c FROM public.cases WHERE id = p_case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF c.returned_at IS NOT NULL THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
  IF c.quote_validated_at IS NULL THEN RAISE EXCEPTION 'Le devis du dossier n’est pas validé'; END IF;
  IF v_reason = '' THEN
    IF c.return_override_at IS NULL THEN RETURN; END IF;
    UPDATE public.cases SET return_override_reason = '', return_override_by = NULL, return_override_at = NULL WHERE id = c.id;
    INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), 'Dérogation de restitution annulée');
    RETURN;
  END IF;
  IF length(v_reason) < 5 THEN RAISE EXCEPTION 'Indiquez le motif de la dérogation'; END IF;
  SELECT count(*) INTO n FROM public.tasks WHERE case_id = c.id AND status <> 'Terminée';
  UPDATE public.cases SET return_override_reason = left(v_reason, 1000), return_override_by = auth.uid(), return_override_at = now() WHERE id = c.id;
  INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), 'Restitution autorisée par dérogation · ' || n || ' intervention(s) ouverte(s) · ' || left(v_reason, 500));
  PERFORM public.notify_leads(c.id, NULL, 'info', 'Restitution autorisée par dérogation · ' || c.plate);
END $$;

-- 13. Dommages et photos de la réception signée, en lecture seule, pour les personnes qui travaillent sur le véhicule
CREATE FUNCTION public.case_reception(p_case uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_read_case(p_case) THEN RAISE EXCEPTION 'Dossier non accessible'; END IF;
  RETURN (SELECT jsonb_build_object('id', i.id, 'version', i.version, 'signed_at', i.signed_at, 'body', i.data->'body', 'damages', coalesce(i.data->'damages', '[]'),
      'photos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'inspection_id', p.inspection_id, 'slot', p.slot, 'damage_id', p.damage_id, 'path', p.path, 'taken_at', p.taken_at) ORDER BY p.taken_at), '[]') FROM public.inspection_photos p WHERE p.inspection_id = i.id))
    FROM public.inspections i WHERE i.case_id = p_case AND i.kind = 'reception' AND i.status = 'signe');
END $$;
CREATE FUNCTION public.can_read_reception_photo(p_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS(SELECT 1 FROM public.inspection_photos p JOIN public.inspections i ON i.id = p.inspection_id
    WHERE p.path = regexp_replace(p_name, '-p\.jpg$', '.jpg') AND i.kind = 'reception' AND i.status = 'signe' AND public.can_read_case(i.case_id))
$$;
CREATE POLICY reception_photos_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'etats-des-lieux' AND name LIKE '%.jpg' AND public.can_read_reception_photo(name));

-- 14. Notifications : lecture par personne, retards signalés une seule fois. Appelée régulièrement par l'application ouverte.
CREATE FUNCTION public.workshop_pulse() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t record; about text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_staff() THEN RAISE EXCEPTION 'Accès réservé aux collaborateurs autorisés'; END IF;
  FOR t IN SELECT k.id, k.case_id, k.title, c.plate, public.task_people(k.id) AS people FROM public.tasks k JOIN public.cases c ON c.id = k.case_id
    WHERE c.returned_at IS NULL AND k.status <> 'Terminée' AND NOT k.late_notified
      AND CASE WHEN k.due_date IS NOT NULL THEN k.due_date < (now() AT TIME ZONE 'Europe/Paris')::date ELSE k.planned_start + make_interval(mins => k.planned_minutes) < now() END
    FOR UPDATE OF k SKIP LOCKED LOOP
    UPDATE public.tasks SET late_notified = true WHERE id = t.id;
    about := 'Intervention en retard · ' || t.title || ' · ' || t.plate;
    INSERT INTO public.notifications(case_id, task_id, kind, title, recipient_id) SELECT t.case_id, t.id, 'retard', about, x FROM unnest(array_append(t.people, NULL)) x;
  END LOOP;
  RETURN jsonb_build_object(
    'unread', (SELECT count(*) FROM public.notifications n WHERE n.read_at IS NULL AND (n.recipient_id = auth.uid() OR (n.recipient_id IS NULL AND public.is_supervisor()))
      AND NOT EXISTS(SELECT 1 FROM public.notification_reads r WHERE r.notification_id = n.id AND r.user_id = auth.uid())),
    'stamp', concat_ws('/', (SELECT max(created_at) FROM public.events), (SELECT max(created_at) FROM public.notifications)));
END $$;
CREATE FUNCTION public.mark_notifications_read(p_ids uuid[] DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_staff() THEN RAISE EXCEPTION 'Accès réservé aux collaborateurs autorisés'; END IF;
  INSERT INTO public.notification_reads(notification_id, user_id) SELECT n.id, auth.uid() FROM public.notifications n
    WHERE (p_ids IS NULL OR n.id = ANY(p_ids)) AND (n.recipient_id = auth.uid() OR (n.recipient_id IS NULL AND public.is_supervisor())) ON CONFLICT DO NOTHING;
END $$;

CREATE FUNCTION public.save_task_categories(p_items jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE x record; v_name text; v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'Réservé à l’administrateur'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'Gardez entre 1 et 40 catégories'; END IF;
  UPDATE public.task_categories SET active = false WHERE active;
  FOR x IN SELECT value AS v, ordinality AS n FROM jsonb_array_elements(p_items) WITH ORDINALITY LOOP
    v_name := btrim(coalesce(x.v->>'name', ''));
    IF length(v_name) NOT BETWEEN 2 AND 60 THEN RAISE EXCEPTION 'Chaque catégorie doit avoir un nom de 2 à 60 caractères'; END IF;
    -- Un nom déjà connu (même masqué) est réutilisé plutôt que dupliqué
    SELECT id INTO v_id FROM public.task_categories WHERE lower(name) = lower(v_name) AND id IS DISTINCT FROM nullif(x.v->>'id', '')::uuid;
    IF v_id IS NOT NULL AND nullif(x.v->>'id', '') IS NOT NULL THEN RAISE EXCEPTION 'La catégorie « % » existe déjà', v_name; END IF;
    v_id := coalesce(v_id, nullif(x.v->>'id', '')::uuid);
    UPDATE public.task_categories SET name = CASE WHEN nullif(x.v->>'id', '') IS NOT NULL THEN v_name ELSE name END, position = x.n, active = true WHERE id = v_id;
    IF NOT FOUND THEN INSERT INTO public.task_categories(name, position) VALUES (v_name, x.n); END IF;
  END LOOP;
END $$;

-- 15. Droits d'exécution : jamais l'anonyme ; fonctions internes réservées à la base
DO $do$ DECLARE f regprocedure; BEGIN
  FOREACH f IN ARRAY ARRAY['public.is_task_worker(uuid)','public.staff_directory()','public.save_case_followup(uuid,jsonb)','public.save_task(uuid,uuid,jsonb)','public.task_action(uuid,text,jsonb)',
    'public.add_task_comment(uuid,text,text[])','public.correct_task_time(uuid,uuid,integer,text)','public.authorize_return(uuid,text)','public.case_reception(uuid)','public.can_read_reception_photo(text)',
    'public.workshop_pulse()','public.mark_notifications_read(uuid[])','public.save_task_categories(jsonb)']::regprocedure[] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM public, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['public.assert_timer_free(uuid,uuid)','public.tasks_timer()','public.tasks_insert()','public.stop_member_timer(uuid,uuid)','public.stop_timers_of_disabled()',
    'public.notify_people(uuid,uuid,text,text,uuid[])','public.notify_leads(uuid,uuid,text,text)','public.task_people(uuid)','public.log_assignee()']::regprocedure[] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM public, anon, authenticated, service_role', f);
  END LOOP;
END $do$;
