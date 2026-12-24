-- Gestion des utilisateurs et contrôle d'accès par rôle. Toute règle est appliquée ici, l'interface ne fait que la refléter.

-- 1. Un seul rôle par compte ; un compte désactivé garde son rôle et son historique.
ALTER TABLE public.user_roles ADD COLUMN disabled_at timestamptz, ADD COLUMN disabled_by uuid;
CREATE UNIQUE INDEX user_roles_one_role_per_user ON public.user_roles (user_id);

-- Les responsables en place avaient tous les droits, y compris celui de nommer d'autres responsables : ils les conservent.
UPDATE public.user_roles SET role='super_admin' WHERE role='responsable';

-- 2. Fonctions de contrôle
CREATE FUNCTION public.role_includes(actual app_role, wanted app_role) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT actual = wanted
      OR (wanted = 'responsable' AND actual = 'super_admin')
      OR (wanted = 'technicien' AND actual IN ('carrossier','peintre'))
$$;

CREATE FUNCTION public.my_role() RETURNS app_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT role FROM public.user_roles WHERE user_id = auth.uid() AND disabled_at IS NULL
$$;

CREATE OR REPLACE FUNCTION public.has_role(u uuid, r app_role) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT (auth.uid() IS NULL OR u = auth.uid() OR coalesce(public.my_role() IN ('responsable','super_admin'), false))
     AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = u AND disabled_at IS NULL AND public.role_includes(role, r))
$$;

CREATE OR REPLACE FUNCTION public.is_staff() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT public.my_role() IS NOT NULL $$;

CREATE OR REPLACE FUNCTION public.is_office() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(public.my_role() IN ('accueil','responsable','super_admin'), false)
$$;

-- Encadrement de l'atelier : affecte et met à jour toutes les interventions.
CREATE FUNCTION public.is_lead() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(public.my_role() IN ('chef_atelier','responsable','super_admin'), false)
$$;

CREATE FUNCTION public.is_supervisor() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT public.is_office() OR public.is_lead() $$;

-- Compte actif pouvant recevoir une intervention.
CREATE FUNCTION public.is_technician(u uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = u AND disabled_at IS NULL AND public.role_includes(role, 'technicien'))
$$;

CREATE FUNCTION public.assignable_staff() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT user_id FROM public.user_roles WHERE public.is_staff() AND disabled_at IS NULL AND public.role_includes(role, 'technicien')
$$;

CREATE OR REPLACE FUNCTION public.can_read_case(c uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.is_supervisor() OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id = c AND assignee_id = auth.uid() AND public.is_staff())
$$;

-- 3. Adaptation des fonctions métier : seuls les contrôles d'accès changent. Un motif introuvable annule la migration.
DO $do$
DECLARE p record; d text;
  tech_check text := $g$NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = target AND role = 'technicien')$g$;
BEGIN
  FOR p IN SELECT * FROM (VALUES
    -- Dossiers véhicules : accueil et chef d'atelier
    (1,'public.case_action(text,uuid,jsonb)', $g$IF NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil'$g$, $g$IF NOT public.is_supervisor() THEN RAISE EXCEPTION 'Réservé à l’accueil et au chef d’atelier'$g$),
    (2,'public.case_action(text,uuid,jsonb)', $g$IF p_action<>'task_status' AND NOT public.is_office() THEN$g$, $g$IF p_action<>'task_status' AND NOT (public.is_office() OR (public.is_lead() AND p_action IN ('task_add','return'))) THEN$g$),
    -- Mise à jour d'une intervention : encadrement, ou technicien affecté
    (3,'public.case_action(text,uuid,jsonb)', $g$IF NOT public.is_office() AND (t.assignee_id$g$, $g$IF NOT public.is_lead() AND (t.assignee_id$g$),
    -- Affectation : encadrement uniquement
    (4,'public.case_action(text,uuid,jsonb)', $g$  INSERT INTO public.tasks(case_id,title$g$, $g$  IF nullif(p_data->>'assignee_id','') IS NOT NULL THEN
   IF NOT public.is_lead() THEN RAISE EXCEPTION 'L’affectation est réservée à l’administrateur et au chef d’atelier'; END IF;
   IF NOT public.is_technician((p_data->>'assignee_id')::uuid) THEN RAISE EXCEPTION 'Choisissez un mécanicien, un carrossier ou un peintre actif'; END IF;
  END IF;
  INSERT INTO public.tasks(case_id,title$g$),
    (5,'public.edit_task(uuid,jsonb)', $g$NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'$g$, $g$NOT public.is_lead() THEN RAISE EXCEPTION 'L’affectation est réservée à l’administrateur et au chef d’atelier'$g$),
    (6,'public.edit_task(uuid,jsonb)', $g$target IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=target AND role='technicien')$g$, $g$target IS NOT NULL AND target IS DISTINCT FROM t.assignee_id AND NOT public.is_technician(target)$g$),
    (7,'public.edit_task(uuid,jsonb)', $g$Choisissez un collaborateur avec le rôle technicien$g$, $g$Choisissez un mécanicien, un carrossier ou un peintre actif$g$),
    -- Rendez-vous : accueil et encadrement ; l'accueil ne change pas l'affectation
    (8,'public.plan_task(uuid,jsonb)', $g$NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'$g$, $g$NOT public.is_supervisor() THEN RAISE EXCEPTION 'Réservé à l’accueil et à l’encadrement'$g$),
    (9,'public.plan_task(uuid,jsonb)', $g$  IF target IS NOT NULL AND target IS DISTINCT FROM t.assignee_id AND $g$ || tech_check, $g$  IF target IS DISTINCT FROM t.assignee_id AND NOT public.is_lead() THEN RAISE EXCEPTION 'L’affectation est réservée à l’administrateur et au chef d’atelier'; END IF;
  IF target IS NOT NULL AND target IS DISTINCT FROM t.assignee_id AND NOT public.is_technician(target)$g$),
    (10,'public.plan_task(uuid,jsonb)', $g$Choisissez un collaborateur avec le rôle technicien$g$, $g$Choisissez un mécanicien, un carrossier ou un peintre actif$g$),
    (11,'public.edit_case(uuid,jsonb)', $g$NOT public.is_office()$g$, $g$NOT public.is_supervisor()$g$),
    (12,'public.save_vehicle(jsonb,uuid)', $g$NOT public.is_office()$g$, $g$NOT public.is_supervisor()$g$),
    (13,'public.create_vehicle_case(uuid,jsonb)', $g$NOT public.is_office()$g$, $g$NOT public.is_supervisor()$g$),
    (14,'public.link_case_vehicle(uuid,uuid)', $g$NOT public.is_office()$g$, $g$NOT public.is_supervisor()$g$),
    -- Pièces : le chef d'atelier demande pour toute intervention et annule ses propres demandes
    (15,'public.save_part_request(jsonb)', $g$NOT public.is_office()$g$, $g$NOT public.is_supervisor()$g$),
    (16,'public.part_request_action(uuid,text,jsonb)', $g$IF NOT public.is_office() AND (t.assignee_id$g$, $g$IF NOT public.is_office() AND NOT (public.is_lead() AND r.requested_by = auth.uid()) AND (t.assignee_id$g$),
    (17,'public.profitability_report(date,date)', $g$ur.role = 'technicien'$g$, $g$public.role_includes(ur.role, 'technicien')$g$),
    (18,'public.profitability_report(date,date)', $g$FROM public.user_roles WHERE role = 'technicien'$g$, $g$FROM public.user_roles WHERE disabled_at IS NULL AND public.role_includes(role, 'technicien')$g$)
  ) v(n, fn, old, new) ORDER BY n LOOP
    d := pg_get_functiondef(p.fn::regprocedure);
    IF position(p.old IN d) = 0 THEN RAISE EXCEPTION 'Contrôle d''accès % introuvable dans %', p.n, p.fn; END IF;
    EXECUTE replace(d, p.old, p.new);
  END LOOP;
END $do$;

-- 4. Lecture étendue au chef d'atelier (clients et véhicules : lecture ; horaires et absences : planning)
ALTER POLICY customers_office_read ON public.customers USING ((SELECT public.is_supervisor()));
ALTER POLICY vehicles_office_read ON public.vehicles USING ((SELECT public.is_supervisor()));
ALTER POLICY registry_events_office_read ON public.registry_events USING ((SELECT public.is_supervisor()));
ALTER POLICY absences_office_read ON public.absences USING ((SELECT public.is_supervisor()));
ALTER POLICY company_settings_office_read ON public.company_settings USING ((SELECT public.is_supervisor()));
ALTER POLICY notifications_read ON public.notifications USING (
  (recipient_id = (SELECT auth.uid()) AND (SELECT public.is_staff())) OR (recipient_id IS NULL AND (SELECT public.is_supervisor())));
ALTER POLICY part_requests_read ON public.part_requests USING (
  (SELECT public.is_supervisor()) OR ((SELECT public.is_staff()) AND (requested_by = (SELECT auth.uid())
    OR EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = part_requests.task_id AND t.assignee_id = (SELECT auth.uid())))));
-- Un compte désactivé ne modifie plus son profil, même avec un jeton encore valide.
ALTER POLICY profiles_update ON public.profiles
  USING (id = (SELECT auth.uid()) AND (SELECT public.is_staff())) WITH CHECK (id = (SELECT auth.uid()) AND (SELECT public.is_staff()));

-- 5. Le Super Admin remplace l'« administrateur principal » unique ; le journal des rôles devient celui des comptes.
-- Originaux d'expertise (montants, assurance) : même règle de lecture que la table expertise_reports
ALTER POLICY files_read ON storage.objects USING (bucket_id='dossiers' AND public.can_read_case((storage.foldername(name))[1]::uuid)
  AND ((storage.foldername(name))[2] IS DISTINCT FROM 'expertises' OR (SELECT public.is_office())));

DROP FUNCTION public.transfer_admin(uuid, boolean);
DROP TABLE public.admin_settings;
ALTER TABLE public.role_changes ADD COLUMN action text NOT NULL DEFAULT 'role'
  CHECK (action IN ('creation','role','identite','email','invitation','reinitialisation','desactivation','reactivation'));
REVOKE UPDATE, DELETE, TRUNCATE ON public.role_changes FROM service_role;

-- 6. Au moins un Super Admin actif, quel que soit le chemin (application, script, suppression de compte)
CREATE FUNCTION public.protect_last_super_admin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF OLD.role = 'super_admin' AND OLD.disabled_at IS NULL
     AND (TG_OP = 'DELETE' OR NEW.role <> 'super_admin' OR NEW.disabled_at IS NOT NULL OR NEW.user_id <> OLD.user_id) THEN
    PERFORM pg_advisory_xact_lock(hashtext('cdv.super_admin'));
    IF NOT EXISTS(SELECT 1 FROM public.user_roles r JOIN auth.users u ON u.id = r.user_id
                  WHERE r.role = 'super_admin' AND r.disabled_at IS NULL AND r.user_id <> OLD.user_id AND u.email_confirmed_at IS NOT NULL) THEN
      RAISE EXCEPTION 'Le dernier Super Admin actif ne peut être ni désactivé ni rétrogradé';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER protect_last_super_admin BEFORE UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.protect_last_super_admin();

-- 7. Gestion des comptes. Un administrateur gère les comptes opérationnels ; seul un Super Admin gère les administrateurs.
CREATE FUNCTION public.check_staff_action(p_user uuid DEFAULT NULL, p_role app_role DEFAULT NULL) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE mine app_role := public.my_role(); theirs app_role;
BEGIN
  IF mine IS NULL OR mine NOT IN ('responsable','super_admin') THEN RAISE EXCEPTION 'Réservé à l’administrateur'; END IF;
  IF p_user IS NOT NULL THEN
    IF p_user = auth.uid() THEN RAISE EXCEPTION 'Vous ne pouvez pas modifier votre propre compte ici'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id = p_user) THEN RAISE EXCEPTION 'Utilisateur introuvable'; END IF;
    SELECT role INTO theirs FROM public.user_roles WHERE user_id = p_user;
  END IF;
  IF mine <> 'super_admin' AND (coalesce(theirs IN ('responsable','super_admin'), false) OR coalesce(p_role IN ('responsable','super_admin'), false)) THEN
    RAISE EXCEPTION 'Seul un Super Admin peut gérer les administrateurs';
  END IF;
END $$;

CREATE FUNCTION public.list_staff() RETURNS TABLE(
  id uuid, display_name text, email text, role app_role, status text, created_at timestamptz,
  last_sign_in_at timestamptz, invited_at timestamptz, manageable boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.check_staff_action(NULL);
  RETURN QUERY SELECT u.id, coalesce(p.display_name, ''), u.email::text, r.role,
      CASE WHEN r.disabled_at IS NOT NULL THEN 'desactive' WHEN u.email_confirmed_at IS NULL THEN 'invitation' ELSE 'actif' END,
      u.created_at, u.last_sign_in_at, u.invited_at,
      u.id <> auth.uid() AND (public.my_role() = 'super_admin' OR coalesce(r.role NOT IN ('responsable','super_admin'), true))
    FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id LEFT JOIN public.user_roles r ON r.user_id = u.id
    WHERE u.deleted_at IS NULL
    ORDER BY r.disabled_at IS NOT NULL, lower(p.display_name), u.created_at;
END $$;

CREATE OR REPLACE FUNCTION public.set_staff_role(p_user uuid, p_role app_role) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_old app_role;
BEGIN
  IF p_user IS NULL OR p_role IS NULL THEN RAISE EXCEPTION 'Choisissez un utilisateur et un rôle'; END IF;
  PERFORM 1 FROM public.user_roles WHERE user_id = p_user FOR UPDATE;
  PERFORM public.check_staff_action(p_user, p_role);
  SELECT role INTO v_old FROM public.user_roles WHERE user_id = p_user;
  IF v_old = p_role THEN RETURN; END IF;
  INSERT INTO public.user_roles(user_id, role) VALUES (p_user, p_role) ON CONFLICT (user_id) DO UPDATE SET role = excluded.role;
  INSERT INTO public.role_changes(user_id, actor_id, old_role, new_role, action)
  VALUES (p_user, auth.uid(), coalesce(v_old::text, ''), p_role::text, CASE WHEN v_old IS NULL THEN 'creation' ELSE 'role' END);
END $$;

CREATE FUNCTION public.set_staff_active(p_user uuid, p_active boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.user_roles;
BEGIN
  IF p_user IS NULL OR p_active IS NULL THEN RAISE EXCEPTION 'Choisissez un utilisateur'; END IF;
  SELECT * INTO r FROM public.user_roles WHERE user_id = p_user FOR UPDATE;
  PERFORM public.check_staff_action(p_user);
  IF r.id IS NULL THEN RAISE EXCEPTION 'Attribuez d’abord un rôle à ce compte'; END IF;
  IF (r.disabled_at IS NULL) = p_active THEN RETURN; END IF;
  UPDATE public.user_roles SET disabled_at = CASE WHEN p_active THEN NULL ELSE now() END,
    disabled_by = CASE WHEN p_active THEN NULL ELSE auth.uid() END WHERE user_id = p_user;
  -- Connexion refusée par le service d'authentification, sessions et liens en cours supprimés, dans la même transaction.
  UPDATE auth.users SET banned_until = CASE WHEN p_active THEN NULL ELSE now() + interval '100 years' END WHERE id = p_user;
  IF NOT p_active THEN
    DELETE FROM auth.sessions WHERE user_id = p_user;
    DELETE FROM auth.one_time_tokens WHERE user_id = p_user;
    -- Le chronomètre en cours s'arrête (temps déjà passé conservé par le trigger de tasks) : plus personne ne pourrait l'arrêter.
    UPDATE public.tasks SET timer_started_at = NULL WHERE assignee_id = p_user AND timer_started_at IS NOT NULL;
  END IF;
  INSERT INTO public.role_changes(user_id, actor_id, old_role, new_role, action)
  VALUES (p_user, auth.uid(), r.role::text, r.role::text, CASE WHEN p_active THEN 'reactivation' ELSE 'desactivation' END);
END $$;

CREATE FUNCTION public.rename_staff(p_user uuid, p_name text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_old text; v_new text := btrim(coalesce(p_name, ''));
BEGIN
  PERFORM public.check_staff_action(p_user);
  IF p_user IS NULL OR length(v_new) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Renseignez le nom de l’utilisateur'; END IF;
  SELECT display_name INTO v_old FROM public.profiles WHERE id = p_user;
  IF v_old = v_new THEN RETURN; END IF;
  UPDATE public.profiles SET display_name = v_new WHERE id = p_user;
  INSERT INTO public.role_changes(user_id, actor_id, action, note) VALUES (p_user, auth.uid(), 'identite', left(v_old || ' → ' || v_new, 300));
END $$;

-- 8. Droits d'exécution : jamais l'anonyme
DO $do$
DECLARE f regprocedure;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.my_role()','public.is_lead()','public.is_supervisor()','public.is_technician(uuid)','public.assignable_staff()',
    'public.role_includes(app_role,app_role)','public.check_staff_action(uuid,app_role)','public.list_staff()','public.set_staff_role(uuid,app_role)',
    'public.set_staff_active(uuid,boolean)','public.rename_staff(uuid,text)']::regprocedure[] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM public, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
  REVOKE EXECUTE ON FUNCTION public.protect_last_super_admin() FROM public, anon, authenticated;
END $do$;
