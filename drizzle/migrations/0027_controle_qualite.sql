-- Contrôle qualité avant toute notification client, historique des contrôles (conformes ou non), restitution liée à l'état des lieux
-- de sortie signé, spécialités des collaborateurs. Ajouts uniquement : l'ancienne version de l'application reste utilisable.

-- 1. Historique des contrôles. La validation en vigueur reste cases.quality_checked_at.
CREATE TABLE public.quality_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  conforming boolean NOT NULL,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
  files text[] NOT NULL DEFAULT '{}' CHECK (cardinality(files) <= 10),
  -- Interventions rouvertes ou créées à la suite d'un contrôle non conforme
  task_ids uuid[] NOT NULL DEFAULT '{}',
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (conforming OR (length(btrim(notes)) >= 3 AND cardinality(task_ids) > 0))
);
CREATE INDEX quality_checks_case_idx ON public.quality_checks(case_id, created_at DESC);
INSERT INTO public.quality_checks(case_id, conforming, notes, actor_id, created_at)
  SELECT id, true, quality_notes, quality_checked_by, quality_checked_at FROM public.cases WHERE quality_checked_at IS NOT NULL;

-- 2. Spécialités : elles orientent l'affectation, elles ne donnent aucun droit.
CREATE TABLE public.staff_skills (
  person_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  skills text[] NOT NULL DEFAULT '{}' CHECK (skills <@ ARRAY['carrosserie','peinture','mecanique','preparation','controle_qualite']),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.quality_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_skills ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.quality_checks, public.staff_skills FROM anon, authenticated, service_role;
GRANT SELECT ON public.quality_checks, public.staff_skills TO authenticated, service_role;
CREATE POLICY quality_checks_read ON public.quality_checks FOR SELECT TO authenticated USING (public.can_read_case(case_id));
CREATE POLICY staff_skills_read ON public.staff_skills FOR SELECT TO authenticated USING ((SELECT public.is_staff()));

ALTER TABLE public.notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('info','affectation','reaffectation','modification','blocage','fin','retard','controle'));
ALTER TABLE public.role_changes DROP CONSTRAINT role_changes_action_check;
ALTER TABLE public.role_changes ADD CONSTRAINT role_changes_action_check
  CHECK (action IN ('creation','role','identite','email','invitation','reinitialisation','desactivation','reactivation','specialites'));

CREATE FUNCTION public.save_staff_skills(p_user uuid, p_skills text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE wanted text[] := ARRAY(SELECT DISTINCT s FROM unnest(coalesce(p_skills, '{}')) s ORDER BY s);
BEGIN
  IF p_user IS NULL THEN RAISE EXCEPTION 'Utilisateur introuvable'; END IF;
  -- Mêmes limites que la gestion des comptes ; un administrateur peut aussi renseigner ses propres spécialités.
  PERFORM public.check_staff_action(CASE WHEN p_user = auth.uid() THEN NULL ELSE p_user END);
  IF NOT wanted <@ ARRAY['carrosserie','peinture','mecanique','preparation','controle_qualite'] THEN RAISE EXCEPTION 'Spécialité inconnue'; END IF;
  IF wanted = coalesce((SELECT skills FROM public.staff_skills WHERE person_id = p_user), '{}') THEN RETURN; END IF;
  INSERT INTO public.staff_skills(person_id, skills, updated_by) VALUES (p_user, wanted, auth.uid())
    ON CONFLICT (person_id) DO UPDATE SET skills = excluded.skills, updated_by = excluded.updated_by, updated_at = now();
  INSERT INTO public.role_changes(user_id, actor_id, action, note) VALUES (p_user, auth.uid(), 'specialites', left(array_to_string(wanted, ', '), 300));
END $$;

-- 3. Contrôle qualité. Conforme : le véhicule est prêt, l'application prévient le client (claim_ready_email).
--    Non conforme : motif obligatoire et au moins une intervention à reprendre ou à créer ; aucune notification au client.
CREATE FUNCTION public.quality_check(p_case uuid, p_ok boolean, p_notes text DEFAULT '', p_files text[] DEFAULT '{}', p_rework jsonb DEFAULT '{}') RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.cases; v_notes text := left(btrim(coalesce(p_notes, '')), 2000); v_files text[] := coalesce(p_files, '{}'); v_tasks uuid[] := '{}'; f text; x uuid; n integer; result uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_lead() THEN RAISE EXCEPTION 'Le contrôle qualité est réservé au chef d’atelier et à l’administrateur'; END IF;
  IF p_ok IS NULL THEN RAISE EXCEPTION 'Indiquez si le contrôle est conforme'; END IF;
  SELECT * INTO c FROM public.cases WHERE id = p_case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF c.returned_at IS NOT NULL THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
  IF c.quote_validated_at IS NULL OR NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id = c.id) OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id = c.id AND status <> 'Terminée') THEN
    RAISE EXCEPTION 'Toutes les interventions doivent être terminées'; END IF;
  FOREACH f IN ARRAY v_files LOOP
    IF f NOT LIKE c.id || '/controle/%' OR f !~ '^[^/]+/controle/[A-Za-z0-9._-]+\.(jpg|png|webp)$'
       OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id = 'dossiers' AND name = f) THEN RAISE EXCEPTION 'Photo introuvable'; END IF;
  END LOOP;

  IF p_ok THEN
    IF c.quality_checked_at IS NOT NULL THEN RAISE EXCEPTION 'Le contrôle qualité est déjà validé'; END IF;
    UPDATE public.cases SET quality_checked_at = now(), quality_checked_by = auth.uid(), quality_notes = v_notes WHERE id = c.id;
    UPDATE public.tasks SET validated_at = now(), validated_by = auth.uid() WHERE case_id = c.id AND validated_at IS NULL;
    INSERT INTO public.quality_checks(case_id, conforming, notes, files, actor_id) VALUES (c.id, true, v_notes, v_files, auth.uid()) RETURNING id INTO result;
    INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), 'Contrôle qualité conforme · véhicule prêt à restituer');
    PERFORM public.notify_leads(c.id, NULL, 'controle', 'Contrôle qualité conforme · véhicule prêt à restituer · ' || c.plate);
    INSERT INTO public.sms_logs(case_id, body, status) VALUES (c.id, 'Bonjour ' || split_part(c.client_name, ' ', 1) || ', votre ' || c.brand || ' ' || c.model
      || ' est prêt à être récupéré à la Carrosserie de Vendeville, 21 rue de Faches, 59175 Vendeville. À bientôt !',
      CASE WHEN c.phone = '' THEN 'Numéro manquant' ELSE 'Test enregistré' END) ON CONFLICT (case_id) WHERE automatic DO NOTHING;
    RETURN result;
  END IF;

  IF length(v_notes) < 3 THEN RAISE EXCEPTION 'Indiquez le motif de la non-conformité'; END IF;
  FOR x IN SELECT DISTINCT v::uuid FROM jsonb_array_elements_text(coalesce(p_rework->'reopen', '[]')) v LOOP
    IF NOT EXISTS(SELECT 1 FROM public.tasks WHERE id = x AND case_id = c.id) THEN RAISE EXCEPTION 'Intervention introuvable'; END IF;
    PERFORM public.task_action(x, 'reopen', jsonb_build_object('reason', 'Contrôle qualité : ' || left(v_notes, 450)));
    v_tasks := v_tasks || x;
  END LOOP;
  IF jsonb_typeof(p_rework->'create') = 'object' THEN
    v_tasks := v_tasks || public.save_task(NULL, c.id, jsonb_build_object('description', v_notes) || (p_rework->'create'));
  END IF;
  IF cardinality(v_tasks) = 0 THEN RAISE EXCEPTION 'Choisissez une intervention à reprendre ou créez une intervention corrective'; END IF;
  UPDATE public.cases SET quality_checked_at = NULL, quality_checked_by = NULL, quality_notes = '' WHERE id = c.id;
  INSERT INTO public.quality_checks(case_id, conforming, notes, files, task_ids, actor_id) VALUES (c.id, false, v_notes, v_files, v_tasks, auth.uid()) RETURNING id INTO result;
  -- Le technicien retrouve le motif et les photos dans l'intervention à faire
  INSERT INTO public.task_comments(task_id, author_id, body, files) SELECT v, auth.uid(), 'Contrôle qualité non conforme : ' || left(v_notes, 1900), v_files FROM unnest(v_tasks) v;
  INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), 'Contrôle qualité non conforme · ' || left(v_notes, 500));
  PERFORM public.notify_leads(c.id, NULL, 'controle', 'Contrôle qualité non conforme · ' || c.plate || ' · ' || left(v_notes, 200));
  RETURN result;
END $$;

-- 4. Fonctions existantes : terminer les travaux n'annonce plus le véhicule comme prêt, seul le contrôle conforme le fait.
DO $do$
DECLARE p record; d text;
BEGIN
  FOR p IN SELECT * FROM (VALUES
    (1,'public.case_action(text,uuid,jsonb)', $g$p_action IN ('task_add','return')$g$, $g$p_action IN ('task_add','return','quality')$g$),
    (2,'public.case_action(text,uuid,jsonb)', $g$  IF NOT public.has_role(auth.uid(),'responsable') THEN RAISE EXCEPTION 'Le contrôle qualité est réservé au responsable'; END IF;
  IF c.quote_validated_at IS NULL OR NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id) OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>'Terminée') THEN RAISE EXCEPTION 'Toutes les interventions doivent être terminées'; END IF;
  IF c.quality_checked_at IS NOT NULL THEN RAISE EXCEPTION 'Le contrôle qualité est déjà validé'; END IF;
  UPDATE public.cases SET quality_checked_at=now(),quality_checked_by=auth.uid(),quality_notes=left(coalesce(p_data->>'notes',''),2000) WHERE id=c.id;
  UPDATE public.tasks SET validated_at=now(),validated_by=auth.uid() WHERE case_id=c.id AND validated_at IS NULL;
  INSERT INTO public.notifications(case_id,title) VALUES(c.id,'Contrôle qualité validé · restitution possible · '||c.plate);
  label:='Contrôle qualité validé par le responsable';$g$,
     $g$  PERFORM public.quality_check(c.id,true,p_data->>'notes');
  RETURN c.id;$g$),
    (3,'public.case_action(text,uuid,jsonb)', $g$IF p_action='task_status' AND NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=result AND status<>'Terminée') THEN
 INSERT INTO public.sms_logs(case_id,body,status) VALUES(result,'Bonjour '||split_part(c.client_name,' ',1)||', votre '||c.brand||' '||c.model||' est prêt à être récupéré à la Carrosserie de Vendeville, 21 rue de Faches, 59175 Vendeville. À bientôt !',CASE WHEN c.phone='' THEN 'Numéro manquant' ELSE 'Test enregistré' END) ON CONFLICT(case_id) WHERE automatic DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n>0 THEN INSERT INTO public.notifications(case_id,title) VALUES(result,'Véhicule prêt à restituer · '||c.plate); END IF;
END IF;$g$,
     $g$IF p_action='task_status' AND t.status IS DISTINCT FROM 'Terminée' AND NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=result AND status<>'Terminée') THEN
 PERFORM public.notify_leads(result,NULL,'controle','Contrôle qualité à faire · '||c.plate||' · '||c.brand||' '||c.model);
END IF;$g$),
    (4,'public.case_action(text,uuid,jsonb)', $g$EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>'Terminée') THEN RAISE EXCEPTION 'Véhicule non prêt'$g$,
     $g$EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>'Terminée') OR (c.quality_checked_at IS NULL AND c.returned_at IS NULL) THEN RAISE EXCEPTION 'Véhicule non prêt'$g$),
    -- La restitution passe par l'état des lieux de sortie signé ; la dérogation motivée de l'administrateur reste possible.
    (5,'public.case_action(text,uuid,jsonb)', $g$'Le contrôle qualité doit être validé par le responsable avant la restitution'; END IF;$g$,
     $g$'Le contrôle qualité doit être validé avant la restitution'; END IF;
  IF c.return_override_at IS NULL AND coalesce(current_setting('cdv.restitution',true),'')<>c.id::text THEN RAISE EXCEPTION 'La restitution s’enregistre avec l’état des lieux de sortie signé'; END IF;$g$),
    (6,'public.sign_inspection(uuid,integer,uuid[],jsonb,jsonb)', $g$IF c.returned_at IS NULL THEN PERFORM public.case_action('return', c.id); END IF;$g$,
     $g$IF c.returned_at IS NULL THEN
      PERFORM set_config('cdv.restitution', c.id::text, true);
      PERFORM public.case_action('return', c.id);
      PERFORM set_config('cdv.restitution', '', true);
    END IF;$g$),
    (7,'public.search_cases(text,text,text,uuid,date,integer,integer)', $g$AND t.status<>'Terminée') THEN 'Prêt à restituer'$g$,
     $g$AND t.status<>'Terminée') THEN CASE WHEN c.quality_checked_at IS NULL THEN 'En attente de contrôle qualité' ELSE 'Prêt à restituer' END$g$),
    (8,'public.search_cases(text,text,text,uuid,date,integer,integer)', $g$      'ready',count(*)$g$,
     $g$      'control',count(*) FILTER(WHERE returned_at IS NULL AND computed_status='En attente de contrôle qualité'),
      'ready',count(*)$g$),
    -- Un seul e-mail par dossier, jamais avant le contrôle conforme. L'envoi automatique vient de la personne qui a contrôlé.
    (9,'public.claim_ready_email(uuid,boolean)', $g$     OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>'Terminée') THEN
    RETURN jsonb_build_object('status','not_ready');
  END IF;$g$,
     $g$     OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>'Terminée')
     OR (c.quality_checked_at IS NULL AND c.returned_at IS NULL) THEN
    RETURN jsonb_build_object('status','not_ready');
  END IF;
  IF NOT public.is_supervisor() THEN RAISE EXCEPTION 'Notification réservée à l’accueil et à l’encadrement'; END IF;$g$)
  ) v(n, fn, old, new) ORDER BY n LOOP
    d := pg_get_functiondef(p.fn::regprocedure);
    IF position(p.old IN d) = 0 THEN RAISE EXCEPTION 'Texte % introuvable dans %', p.n, p.fn; END IF;
    EXECUTE replace(d, p.old, p.new);
  END LOOP;
END $do$;

-- 5. Droits d'exécution : jamais l'anonyme
REVOKE EXECUTE ON FUNCTION public.quality_check(uuid,boolean,text,text[],jsonb), public.save_staff_skills(uuid,text[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.quality_check(uuid,boolean,text,text[],jsonb), public.save_staff_skills(uuid,text[]) TO authenticated;
