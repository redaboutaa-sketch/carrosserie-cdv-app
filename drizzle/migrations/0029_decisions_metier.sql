-- Décisions métier : rôle Administratif, chef d'atelier affectable, diagnostic et démontage avant devis avec accord tracé,
-- contrôle qualité par une personne ayant participé aux travaux, situation de facturation à la livraison.
-- Ajouts uniquement : l'ancienne version de l'application reste utilisable.

-- Remplace un passage précis d'une fonction existante ; la migration échoue si le passage n'est pas trouvé exactement `n` fois.
CREATE FUNCTION pg_temp.patch(f regprocedure, old text, new text, n integer DEFAULT 1) RETURNS void LANGUAGE plpgsql AS $$
DECLARE src text := pg_get_functiondef(f); found integer := (length(src) - length(replace(src, old, ''))) / length(old);
BEGIN
  IF found <> n THEN RAISE EXCEPTION '% : passage trouvé % fois au lieu de % : %', f, found, n, left(old, 80); END IF;
  EXECUTE replace(src, old, new);
END $$;

-- 1. Rôles
CREATE OR REPLACE FUNCTION public.is_office() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(public.my_role() IN ('accueil','administratif','responsable','super_admin'), false)
$$;
/* Devis, factures et règlements */
CREATE FUNCTION public.is_billing() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(public.my_role() IN ('administratif','responsable','super_admin'), false)
$$;
/* Peut recevoir une intervention : le chef d'atelier aussi */
CREATE OR REPLACE FUNCTION public.is_technician(u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = u AND disabled_at IS NULL AND (role = 'chef_atelier' OR public.role_includes(role, 'technicien')))
$$;
CREATE OR REPLACE FUNCTION public.assignable_staff() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT user_id FROM public.user_roles WHERE public.is_staff() AND disabled_at IS NULL AND (role = 'chef_atelier' OR public.role_includes(role, 'technicien'))
$$;
SELECT pg_temp.patch('public.staff_directory()', 'public.role_includes(r.role, ''technicien'')', '(r.role = ''chef_atelier'' OR public.role_includes(r.role, ''technicien''))');
SELECT pg_temp.patch('public.save_task(uuid,uuid,jsonb)', 'Choisissez un mécanicien, un carrossier ou un peintre actif', 'Choisissez un technicien ou un chef d’atelier actif');
-- Le chef d'atelier responsable du dossier lit déjà les notifications de l'encadrement : pas de doublon.
CREATE OR REPLACE FUNCTION public.notify_leads(p_case uuid, p_task uuid, p_kind text, p_title text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.notifications(case_id, task_id, kind, title) VALUES (p_case, p_task, p_kind, left(p_title, 400));
  SELECT public.notify_people(p_case, p_task, p_kind, p_title, ARRAY(SELECT c.manager_id FROM public.cases c JOIN public.user_roles r ON r.user_id = c.manager_id
    WHERE c.id = p_case AND r.disabled_at IS NULL AND public.role_includes(r.role, 'technicien')));
$$;

DO $$
DECLARE f regprocedure;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.quote_action(text,uuid,jsonb)','public.invoice_draft_action(text,uuid,jsonb)','public.claim_quote_send(uuid)',
    'public.finish_quote_send(uuid,uuid,text,text,text)','public.save_invoice_payment(jsonb)','public.save_expertise_report(jsonb)']::regprocedure[] LOOP
    PERFORM pg_temp.patch(f, 'NOT public.has_role(auth.uid(), ''responsable'')', 'NOT public.is_billing()');
  END LOOP;
END $$;
SELECT pg_temp.patch('public.save_invoice_payment(jsonb)', 'Les règlements sont réservés au responsable', 'Les règlements sont réservés au service administratif et à l’administrateur');
SELECT pg_temp.patch(f, 'sont réservés à l''''administrateur', 'sont réservés au service administratif et à l’administrateur')
  FROM unnest(ARRAY['public.quote_action(text,uuid,jsonb)','public.invoice_draft_action(text,uuid,jsonb)','public.claim_quote_send(uuid)','public.finish_quote_send(uuid,uuid,text,text,text)']::regprocedure[]) f;
SELECT pg_temp.patch('public.save_expertise_report(jsonb)', 'est réservé à l''''administrateur', 'est réservé au service administratif et à l’administrateur');
ALTER POLICY invoice_payments_read ON public.invoice_payments USING ((SELECT public.is_billing()));
ALTER POLICY archive_files_insert ON storage.objects WITH CHECK (bucket_id = 'archives' AND (SELECT public.is_billing()));

-- 2. Travaux autorisés avant le devis : diagnostic et démontage, avec l'accord du client tracé.
ALTER TABLE public.task_categories ADD COLUMN before_quote boolean NOT NULL DEFAULT false;
UPDATE public.task_categories SET before_quote = true WHERE name IN ('Diagnostic','Démontage');
/* Intervention créée avant l'accord sur le devis : elle ne compte pas comme réparation. */
ALTER TABLE public.tasks ADD COLUMN before_quote boolean NOT NULL DEFAULT false;
CREATE TABLE public.case_authorizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  method text NOT NULL CHECK (method IN ('Signature','Téléphone','E-mail','En personne','Courrier')),
  obtained_at timestamptz NOT NULL,
  /* Personne ayant recueilli l'accord ; actor_id est celle qui l'a saisi. */
  collected_by uuid NOT NULL REFERENCES public.profiles(id),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  proof_path text NOT NULL DEFAULT '' CHECK (length(proof_path) <= 500),
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX case_authorizations_case_idx ON public.case_authorizations(case_id, created_at DESC);

/* Devis refusé, sans autre devis en cours : le véhicule peut être remonté puis rendu sans réparation. */
CREATE FUNCTION public.quote_declined(p_case uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(SELECT 1 FROM public.cases WHERE id = p_case AND quote_validated_at IS NULL)
    AND EXISTS(SELECT 1 FROM public.quotes WHERE case_id = p_case AND status = 'Refusé')
    AND NOT EXISTS(SELECT 1 FROM public.quotes WHERE case_id = p_case AND status <> 'Refusé')
$$;
/* Une réparation existe, et plus aucune intervention n'est ouverte. */
CREATE FUNCTION public.work_done(p_case uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(SELECT 1 FROM public.tasks WHERE case_id = p_case AND NOT before_quote)
    AND NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id = p_case AND status <> 'Terminée')
$$;
/* Refuse un travail tant que le devis n'est pas accepté, sauf ceux prévus par l'atelier. */
CREATE FUNCTION public.assert_work_allowed(p_case uuid, p_category text) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM public.cases WHERE id = p_case AND quote_validated_at IS NOT NULL) THEN RETURN; END IF;
  IF p_category = 'Remontage' AND public.quote_declined(p_case) THEN RETURN; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.task_categories WHERE name = p_category AND before_quote) THEN
    RAISE EXCEPTION 'Validez le devis avant les réparations : seuls le diagnostic et le démontage sont possibles avant'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.case_authorizations WHERE case_id = p_case) THEN
    RAISE EXCEPTION 'Enregistrez d’abord l’accord du client pour le diagnostic ou le démontage'; END IF;
END $$;
CREATE FUNCTION public.authorize_early_work(p_case uuid, p_data jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.cases; result uuid; v_at timestamptz; v_by uuid; v_proof text := btrim(coalesce(p_data->>'proof_path', ''));
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_supervisor() THEN RAISE EXCEPTION 'Réservé à l’accueil et à l’encadrement'; END IF;
  SELECT * INTO c FROM public.cases WHERE id = p_case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF c.returned_at IS NOT NULL THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
  IF c.quote_validated_at IS NOT NULL THEN RAISE EXCEPTION 'Le devis est déjà validé'; END IF;
  IF coalesce(p_data->>'method', '') NOT IN ('Signature','Téléphone','E-mail','En personne','Courrier') THEN RAISE EXCEPTION 'Indiquez comment le client a donné son accord'; END IF;
  BEGIN
    v_at := (p_data->>'obtained_at')::timestamptz; v_by := (p_data->>'collected_by')::uuid;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Date ou personne invalide'; END;
  IF v_at IS NULL OR v_at > now() + interval '10 minutes' OR v_at < c.created_at - interval '60 days' THEN RAISE EXCEPTION 'Vérifiez la date de l’accord'; END IF;
  IF v_by IS NULL OR NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = v_by AND disabled_at IS NULL) THEN RAISE EXCEPTION 'Indiquez qui a recueilli l’accord'; END IF;
  IF v_proof <> '' AND (split_part(v_proof, '/', 1) <> c.id::text OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id = 'dossiers' AND name = v_proof)) THEN
    RAISE EXCEPTION 'Justificatif introuvable'; END IF;
  INSERT INTO public.case_authorizations(case_id, method, obtained_at, collected_by, notes, proof_path, actor_id)
    VALUES (c.id, p_data->>'method', v_at, v_by, left(btrim(coalesce(p_data->>'notes', '')), 1000), v_proof, auth.uid()) RETURNING id INTO result;
  INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), 'Accord du client pour diagnostic et démontage · ' || (p_data->>'method') || ' · recueilli par '
    || (SELECT display_name FROM public.profiles WHERE id = v_by));
  RETURN result;
END $$;

SELECT pg_temp.patch('public.save_task(uuid,uuid,jsonb)', '    IF c.quote_validated_at IS NULL THEN RAISE EXCEPTION ''Validez le devis avant les interventions''; END IF;
', '');
SELECT pg_temp.patch('public.save_task(uuid,uuid,jsonb)', 'RAISE EXCEPTION ''Choisissez une catégorie de la liste''; END IF;',
  'RAISE EXCEPTION ''Choisissez une catégorie de la liste''; END IF;
  IF fresh OR t.category IS DISTINCT FROM o.category THEN PERFORM public.assert_work_allowed(c.id, t.category); END IF;');
SELECT pg_temp.patch('public.save_task(uuid,uuid,jsonb)', 'due_date, workstation, damage_ids)
    VALUES', 'due_date, workstation, damage_ids, before_quote)
    VALUES');
SELECT pg_temp.patch('public.save_task(uuid,uuid,jsonb)', 't.workstation, t.damage_ids) RETURNING', 't.workstation, t.damage_ids, c.quote_validated_at IS NULL) RETURNING');
SELECT pg_temp.patch('public.case_action(text,uuid,jsonb)', 'IF c.quote_validated_at IS NULL THEN RAISE EXCEPTION ''Devis non validé''; END IF;', 'PERFORM public.assert_work_allowed(c.id, t.category);');
SELECT pg_temp.patch('public.case_action(text,uuid,jsonb)', 'IF p_action=''task_status'' AND t.status IS DISTINCT FROM ''Terminée'' AND NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=result AND status<>''Terminée'') THEN',
  'IF p_action=''task_status'' AND t.status IS DISTINCT FROM ''Terminée'' AND c.quote_validated_at IS NOT NULL AND public.work_done(result) THEN');
SELECT pg_temp.patch('public.case_action(text,uuid,jsonb)', 'IF NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id) OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>''Terminée'') OR (c.quality', 'IF NOT public.work_done(c.id) OR (c.quality');
SELECT pg_temp.patch('public.quality_check(uuid,boolean,text,text[],jsonb)', 'NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id = c.id) OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id = c.id AND status <> ''Terminée'')', 'NOT public.work_done(c.id)');
SELECT pg_temp.patch('public.claim_ready_email(uuid,boolean)', 'NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id)
     OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>''Terminée'')', 'NOT public.work_done(c.id)');
SELECT pg_temp.patch('public.ready_email_preview(uuid)', 'NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id) OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>''Terminée'')', 'NOT public.work_done(c.id)');
SELECT pg_temp.patch('public.search_cases(text,text,text,uuid,date,integer,integer)', 'EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id=c.id) AND NOT EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id=c.id AND t.status<>''Terminée'')', 'public.work_done(c.id)');
SELECT pg_temp.patch('public.search_cases(text,text,text,uuid,date,integer,integer)', 't.status IN (''En cours de réparation'',''Terminée'')', '(t.status=''En cours de réparation'' OR (t.status=''Terminée'' AND NOT t.before_quote))');

-- 3. Contrôle qualité par une personne ayant participé aux travaux : possible, avec une justification conservée.
ALTER TABLE public.quality_checks ADD COLUMN participated boolean NOT NULL DEFAULT false, ADD COLUMN participation_reason text NOT NULL DEFAULT '' CHECK (length(participation_reason) <= 500);
CREATE FUNCTION public.took_part(p_case uuid, p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(SELECT 1 FROM public.tasks WHERE case_id = p_case AND assignee_id = p_user)
    OR EXISTS(SELECT 1 FROM public.task_members m JOIN public.tasks t ON t.id = m.task_id WHERE t.case_id = p_case AND m.person_id = p_user)
    OR EXISTS(SELECT 1 FROM public.task_time_log l JOIN public.tasks t ON t.id = l.task_id WHERE t.case_id = p_case AND l.person_id = p_user)
$$;
SELECT pg_temp.patch('public.quality_check(uuid,boolean,text,text[],jsonb)', 'v_tasks uuid[] := ''{}''; f text;',
  'v_tasks uuid[] := ''{}''; v_self boolean := public.took_part(p_case, auth.uid()); v_why text := left(btrim(coalesce(p_rework->>''participation'', '''')), 500); f text;');
SELECT pg_temp.patch('public.quality_check(uuid,boolean,text,text[],jsonb)', 'RAISE EXCEPTION ''Le contrôle qualité est déjà validé''; END IF;',
  'RAISE EXCEPTION ''Le contrôle qualité est déjà validé''; END IF;
    IF v_self AND length(v_why) < 5 THEN RAISE EXCEPTION ''Vous avez participé aux travaux : indiquez pourquoi vous réalisez aussi le contrôle qualité''; END IF;');
SELECT pg_temp.patch('public.quality_check(uuid,boolean,text,text[],jsonb)', 'notes, files, actor_id) VALUES (c.id, true, v_notes, v_files, auth.uid())',
  'notes, files, actor_id, participated, participation_reason) VALUES (c.id, true, v_notes, v_files, auth.uid(), v_self, CASE WHEN v_self THEN v_why ELSE '''' END)');
SELECT pg_temp.patch('public.quality_check(uuid,boolean,text,text[],jsonb)', '''Contrôle qualité conforme · véhicule prêt à restituer'');',
  '''Contrôle qualité conforme · véhicule prêt à restituer'' || CASE WHEN v_self THEN '' · contrôlé par une personne ayant participé aux travaux : '' || v_why ELSE '''' END);');
SELECT pg_temp.patch('public.quality_check(uuid,boolean,text,text[],jsonb)', 'notes, files, task_ids, actor_id) VALUES (c.id, false, v_notes, v_files, v_tasks, auth.uid())',
  'notes, files, task_ids, actor_id, participated) VALUES (c.id, false, v_notes, v_files, v_tasks, auth.uid(), v_self)');

-- 4. Situation de facturation au moment de rendre le véhicule.
CREATE TABLE public.billing_confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 5 AND 1000),
  /* Montants connus au moment de la confirmation : elle ne vaut plus s'ils augmentent. */
  uninvoiced numeric NOT NULL,
  customer_due numeric NOT NULL,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX billing_confirmations_case_idx ON public.billing_confirmations(case_id, created_at DESC);
/* Calcul unique, à partir des devis, factures et règlements. Interne : aucun droit d'appel direct. */
CREATE FUNCTION public.billing_state(p_case uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH inv AS (
    SELECT public.document_ttc(i.lines, i.vat_rate) AS ttc,
      least(public.document_ttc(i.lines, i.vat_rate), greatest(0, coalesce(nullif(i.insurance->>'covered', '')::numeric, 0))) AS covered,
      coalesce((SELECT sum(amount) FROM public.invoice_payments p WHERE p.invoice_id = i.id AND p.method <> 'Assurance'), 0) AS paid_customer,
      coalesce((SELECT sum(amount) FROM public.invoice_payments p WHERE p.invoice_id = i.id AND p.method = 'Assurance'), 0) AS paid_insurance
    FROM public.invoices i WHERE i.case_id = p_case
  ), t AS (
    SELECT count(*) AS invoices, coalesce(sum(ttc), 0) AS invoiced, coalesce(sum(covered), 0) AS covered, coalesce(sum(paid_customer + paid_insurance), 0) AS paid,
      coalesce(sum(greatest(0, least(ttc - covered - paid_customer, ttc - paid_customer - paid_insurance))), 0) AS customer_due,
      coalesce(sum(greatest(0, least(covered - paid_insurance, ttc - paid_customer - paid_insurance))), 0) AS insurance_due
    FROM inv
  ), q AS (
    SELECT coalesce(sum(public.document_ttc(lines, vat_rate)), 0) AS uninvoiced FROM public.quotes WHERE case_id = p_case AND status = 'Accepté'
  )
  SELECT jsonb_build_object('invoices', t.invoices, 'invoiced', t.invoiced, 'covered', t.covered, 'paid', t.paid, 'customer_due', t.customer_due, 'insurance_due', t.insurance_due,
    'uninvoiced', q.uninvoiced, 'drafts', (SELECT count(*) FROM public.invoice_drafts WHERE case_id = p_case),
    /* Devis accepté hors de l'application : le montant n'est pas connu, mais rien n'a été facturé. */
    'missing', t.invoices = 0 AND c.quote_validated_at IS NOT NULL,
    'anomaly', (t.invoices = 0 AND c.quote_validated_at IS NOT NULL) OR q.uninvoiced > 0 OR t.customer_due > 0)
  FROM t, q, public.cases c WHERE c.id = p_case
$$;
CREATE FUNCTION public.billing_confirmed(p_case uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(SELECT 1 FROM public.billing_confirmations k, public.billing_state(p_case) s WHERE k.case_id = p_case
    AND (s->>'customer_due')::numeric + (s->>'uninvoiced')::numeric <= k.customer_due + k.uninvoiced)
$$;
/* Accueil et administration : montants. Chef d'atelier : seulement s'il reste un point à régler. */
CREATE FUNCTION public.case_billing(p_case uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_supervisor() THEN RAISE EXCEPTION 'Réservé à l’accueil et à l’encadrement'; END IF;
  s := public.billing_state(p_case);
  IF s IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  s := s || jsonb_build_object('confirmed', public.billing_confirmed(p_case), 'amounts', public.is_office(),
    'confirmation', (SELECT to_jsonb(k) - 'uninvoiced' - 'customer_due' FROM public.billing_confirmations k WHERE k.case_id = p_case ORDER BY created_at DESC LIMIT 1));
  IF public.is_office() THEN RETURN s; END IF;
  RETURN jsonb_build_object('invoices', s->'invoices', 'missing', s->'missing', 'anomaly', s->'anomaly', 'confirmed', s->'confirmed', 'confirmation', s->'confirmation', 'amounts', false,
    'to_invoice', (s->>'uninvoiced')::numeric > 0, 'unpaid', (s->>'customer_due')::numeric > 0, 'insurance_pending', (s->>'insurance_due')::numeric > 0);
END $$;
CREATE FUNCTION public.confirm_billing(p_case uuid, p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.cases; s jsonb; result uuid; v_reason text := left(btrim(coalesce(p_reason, '')), 1000);
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_billing() THEN RAISE EXCEPTION 'Réservé au service administratif et à l’administrateur'; END IF;
  SELECT * INTO c FROM public.cases WHERE id = p_case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF c.returned_at IS NOT NULL THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
  s := public.billing_state(c.id);
  IF NOT (s->>'anomaly')::boolean THEN RAISE EXCEPTION 'La facturation est à jour : aucune confirmation n’est nécessaire'; END IF;
  IF length(v_reason) < 5 THEN RAISE EXCEPTION 'Indiquez le motif'; END IF;
  INSERT INTO public.billing_confirmations(case_id, reason, uninvoiced, customer_due, actor_id)
    VALUES (c.id, v_reason, (s->>'uninvoiced')::numeric, (s->>'customer_due')::numeric, auth.uid()) RETURNING id INTO result;
  INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), 'Livraison confirmée malgré la facturation · ' || left(v_reason, 500));
  PERFORM public.notify_leads(c.id, NULL, 'info', 'Livraison possible malgré la facturation · ' || c.plate);
  RETURN result;
END $$;

SELECT pg_temp.patch('public.case_action(text,uuid,jsonb)', 'IF c.quote_validated_at IS NULL OR (c.return_override_at IS NULL AND (NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id) OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>''Terminée''))) THEN RAISE EXCEPTION ''Toutes les interventions doivent être terminées''; END IF;
  IF c.quality_checked_at IS NULL AND c.return_override_at IS NULL THEN RAISE EXCEPTION ''Le contrôle qualité doit être validé avant la restitution''; END IF;',
 'IF c.return_override_at IS NULL THEN
   IF public.quote_declined(c.id) THEN
    IF EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>''Terminée'') THEN RAISE EXCEPTION ''Toutes les interventions doivent être terminées''; END IF;
   ELSE
    IF c.quote_validated_at IS NULL OR NOT public.work_done(c.id) THEN RAISE EXCEPTION ''Toutes les interventions doivent être terminées''; END IF;
    IF c.quality_checked_at IS NULL THEN RAISE EXCEPTION ''Le contrôle qualité doit être validé avant la restitution''; END IF;
   END IF;
  END IF;');
SELECT pg_temp.patch('public.case_action(text,uuid,jsonb)', 'c.return_override_reason ELSE '''' END;', 'c.return_override_reason WHEN public.quote_declined(c.id) THEN '' · devis refusé, sans réparation'' ELSE '''' END;');
SELECT pg_temp.patch('public.case_action(text,uuid,jsonb)', 'RAISE EXCEPTION ''La restitution s’enregistre avec l’état des lieux de sortie signé''; END IF;', 'RAISE EXCEPTION ''La restitution s’enregistre avec l’état des lieux de sortie signé''; END IF;
  IF c.return_override_at IS NULL AND (public.billing_state(c.id)->>''anomaly'')::boolean AND NOT public.billing_confirmed(c.id) THEN RAISE EXCEPTION ''Facturation à régulariser : le service administratif ou l’administrateur doit confirmer la livraison avec un motif''; END IF;');
-- Un devis jamais validé ne doit pas empêcher l'administrateur de rendre un véhicule.
SELECT pg_temp.patch('public.authorize_return(uuid,text)', '  IF c.quote_validated_at IS NULL THEN RAISE EXCEPTION ''Le devis du dossier n’est pas validé''; END IF;
', '');

-- 5. Droits : lecture seule, écritures par les fonctions ci-dessus.
ALTER TABLE public.case_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_confirmations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.case_authorizations, public.billing_confirmations FROM anon, authenticated, service_role;
GRANT SELECT ON public.case_authorizations, public.billing_confirmations TO authenticated, service_role;
CREATE POLICY case_authorizations_read ON public.case_authorizations FOR SELECT TO authenticated USING (public.can_read_case(case_id));
CREATE POLICY billing_confirmations_read ON public.billing_confirmations FOR SELECT TO authenticated USING ((SELECT public.is_office()));
REVOKE ALL ON FUNCTION public.is_billing(), public.quote_declined(uuid), public.work_done(uuid), public.assert_work_allowed(uuid,text), public.authorize_early_work(uuid,jsonb),
  public.took_part(uuid,uuid), public.billing_state(uuid), public.billing_confirmed(uuid), public.case_billing(uuid), public.confirm_billing(uuid,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_billing() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.authorize_early_work(uuid,jsonb), public.case_billing(uuid), public.confirm_billing(uuid,text) TO authenticated;
