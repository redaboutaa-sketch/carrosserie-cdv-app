-- Livraison : contrôle qualité réutilisé à la sortie, suivi des véhicules à rendre, clôture administrative distincte de la restitution.
-- Ajouts uniquement ; les états des lieux déjà signés ne sont pas modifiés.
CREATE FUNCTION pg_temp.patch(f regprocedure, old text, new text, n integer DEFAULT 1) RETURNS void LANGUAGE plpgsql AS $$
DECLARE src text := pg_get_functiondef(f); found integer := (length(src) - length(replace(src, old, ''))) / length(old);
BEGIN
  IF found <> n THEN RAISE EXCEPTION '% : passage trouvé % fois au lieu de % : %', f, found, n, left(old, 80); END IF;
  EXECUTE replace(src, old, new);
END $$;

/* 'controle' : vérifié par l'atelier au contrôle qualité. 'sortie' : vérifié avec le client à la restitution. */
ALTER TABLE public.inspection_checklist ADD COLUMN phase text NOT NULL DEFAULT 'controle' CHECK (phase IN ('controle', 'sortie'));
UPDATE public.inspection_checklist SET phase = 'sortie' WHERE label IN
  ('Contrôle de la propreté intérieure et extérieure', 'Absence de nouveaux dommages constatés', 'Clés et accessoires restitués', 'Explications données au client');
SELECT pg_temp.patch('public.save_inspection_checklist(jsonb)', 'checklist(id, label, scope, position, active)', 'checklist(id, label, scope, position, active, phase)');
SELECT pg_temp.patch('public.save_inspection_checklist(jsonb)', 'x->>''scope'', n, true FROM', 'x->>''scope'', n, true, coalesce(x->>''phase'', (SELECT o.phase FROM public.inspection_checklist o WHERE o.id::text = x->>''id''), ''controle'') FROM');
SELECT pg_temp.patch('public.save_inspection_checklist(jsonb)', 'scope = excluded.scope,', 'scope = excluded.scope, phase = excluded.phase,');

-- Contrôle déjà validé (ou devis refusé, sans travaux) : seuls les points propres à la restitution restent obligatoires.
SELECT pg_temp.patch('public.sign_inspection(uuid,integer,uuid[],jsonb,jsonb)', 'WHERE k.active AND (k.scope',
  'WHERE k.active AND (k.phase = ''sortie'' OR (c.quality_checked_at IS NULL AND NOT public.quote_declined(c.id))) AND (k.scope');
SELECT pg_temp.patch('public.inspection_context(uuid)', '''company'', (SELECT', '''quality'', CASE WHEN c.quality_checked_at IS NOT NULL THEN jsonb_build_object(''at'', c.quality_checked_at, ''by'', coalesce((SELECT p.display_name FROM public.profiles p WHERE p.id = c.quality_checked_by), ''''),
      ''checks'', coalesce((SELECT q.checks FROM public.quality_checks q WHERE q.case_id = c.id AND q.conforming ORDER BY q.created_at DESC LIMIT 1), ''[]'')) END,
    ''company'', (SELECT');

/* Points vérifiés pendant le contrôle qualité. */
ALTER TABLE public.quality_checks ADD COLUMN checks jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(checks) = 'array');
SELECT pg_temp.patch('public.quality_check(uuid,boolean,text,text[],jsonb)', 'DECLARE c public.cases;', 'DECLARE v_checks jsonb := coalesce(p_rework->''checks'', ''[]''); c public.cases;');
SELECT pg_temp.patch('public.quality_check(uuid,boolean,text,text[],jsonb)', 'IF p_ok IS NULL THEN RAISE', 'IF jsonb_typeof(v_checks) <> ''array'' OR jsonb_array_length(v_checks) > 60 OR EXISTS(SELECT 1 FROM jsonb_array_elements(v_checks) k
    WHERE coalesce(k->>''result'', '''') NOT IN (''conforme'', ''non_conforme'', ''non_applicable'') OR length(coalesce(k->>''label'', '''')) NOT BETWEEN 1 AND 200) THEN RAISE EXCEPTION ''Points de contrôle invalides''; END IF;
  IF p_ok AND EXISTS(SELECT 1 FROM jsonb_array_elements(v_checks) k WHERE k->>''result'' = ''non_conforme'') THEN RAISE EXCEPTION ''Un point est non conforme : enregistrez une non-conformité''; END IF;
  v_checks := (SELECT coalesce(jsonb_agg(jsonb_build_object(''label'', k->>''label'', ''result'', k->>''result'')), ''[]'') FROM jsonb_array_elements(v_checks) k);
  IF p_ok IS NULL THEN RAISE');
SELECT pg_temp.patch('public.quality_check(uuid,boolean,text,text[],jsonb)', 'RETURNING id INTO result;', 'RETURNING id INTO result;
  UPDATE public.quality_checks SET checks = v_checks WHERE id = result;', 2);

/* Clôture administrative et financière : après la restitution physique, jamais à sa place. */
ALTER TABLE public.cases
  ADD COLUMN closed_at timestamptz,
  ADD COLUMN closed_by uuid,
  ADD COLUMN closing_note text NOT NULL DEFAULT '' CHECK (length(closing_note) <= 1000);
-- Dossiers déjà rendus et sans somme due : clôturés. Les autres restent dans le suivi administratif.
UPDATE public.cases c SET closed_at = now(), closing_note = 'Clôture reprise à la mise en place du suivi'
  WHERE c.returned_at IS NOT NULL AND NOT (SELECT (s->>'anomaly')::boolean OR (s->>'insurance_due')::numeric > 0 FROM public.billing_state(c.id) s);

CREATE FUNCTION public.close_case(p_case uuid, p_note text DEFAULT '') RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.cases; s jsonb; v_note text := left(btrim(coalesce(p_note, '')), 1000); v_due boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_billing() THEN RAISE EXCEPTION 'La clôture est réservée au service administratif et à l’administrateur'; END IF;
  SELECT * INTO c FROM public.cases WHERE id = p_case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF c.returned_at IS NULL THEN RAISE EXCEPTION 'Le véhicule n’est pas encore restitué'; END IF;
  IF c.closed_at IS NOT NULL THEN RETURN; END IF;
  s := public.billing_state(c.id);
  v_due := (s->>'anomaly')::boolean OR (s->>'insurance_due')::numeric > 0;
  IF v_due AND public.my_role() NOT IN ('responsable', 'super_admin') THEN RAISE EXCEPTION 'Il reste une facture ou une somme à régulariser : seul l’administrateur peut clôturer, avec un motif'; END IF;
  IF v_due AND length(v_note) < 5 THEN RAISE EXCEPTION 'Indiquez pourquoi le dossier est clôturé malgré la facturation'; END IF;
  UPDATE public.cases SET closed_at = now(), closed_by = auth.uid(), closing_note = v_note WHERE id = c.id;
  INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), 'Dossier clôturé' || CASE WHEN v_note <> '' THEN ' · ' || v_note ELSE '' END);
END $$;
CREATE FUNCTION public.reopen_closed_case(p_case uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_billing() THEN RAISE EXCEPTION 'Réservé au service administratif et à l’administrateur'; END IF;
  UPDATE public.cases SET closed_at = NULL, closed_by = NULL, closing_note = '' WHERE id = p_case AND closed_at IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ce dossier n’est pas clôturé'; END IF;
  INSERT INTO public.events(case_id, actor_id, title) VALUES (p_case, auth.uid(), 'Suivi administratif rouvert');
END $$;

/* Véhicules à contrôler, à rendre, puis à clôturer. Montants réservés à l'accueil et à l'administration. */
CREATE FUNCTION public.delivery_board() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_amounts boolean := public.is_office();
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_supervisor() THEN RAISE EXCEPTION 'Réservé à l’accueil et à l’encadrement'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'plate', c.plate, 'brand', c.brand, 'model', c.model, 'client', c.client_name, 'returned_at', c.returned_at, 'expected', c.expected_return_date,
      'group', g.v, 'tasks', (SELECT count(*) FROM public.tasks t WHERE t.case_id = c.id), 'done', (SELECT count(*) FROM public.tasks t WHERE t.case_id = c.id AND t.status = 'Terminée'),
      'quality_at', c.quality_checked_at, 'declined', d.v, 'override', c.return_override_at IS NOT NULL, 'email', c.ready_email_status,
      'entry', EXISTS(SELECT 1 FROM public.inspections i WHERE i.case_id = c.id AND i.kind = 'reception' AND i.status = 'signe'),
      'exit', CASE WHEN EXISTS(SELECT 1 FROM public.inspections i WHERE i.case_id = c.id AND i.kind = 'restitution' AND i.status = 'signe') THEN 'signe'
        WHEN EXISTS(SELECT 1 FROM public.inspections i WHERE i.case_id = c.id AND i.kind = 'restitution' AND i.status = 'brouillon') THEN 'brouillon' ELSE 'aucun' END,
      'invoices', (s->>'invoices')::integer, 'to_invoice', (s->>'missing')::boolean OR (s->>'uninvoiced')::numeric > 0, 'unpaid', (s->>'customer_due')::numeric > 0,
      'insured', (s->>'covered')::numeric > 0, 'insurance_pending', (s->>'insurance_due')::numeric > 0, 'confirmed', public.billing_confirmed(c.id),
      'customer_due', CASE WHEN v_amounts THEN s->'customer_due' END, 'insurance_due', CASE WHEN v_amounts THEN s->'insurance_due' END)
      ORDER BY c.returned_at NULLS FIRST, c.expected_return_date NULLS LAST, c.entry_date), '[]')
    FROM public.cases c CROSS JOIN LATERAL (SELECT public.quote_declined(c.id) v) d
    CROSS JOIN LATERAL (SELECT CASE WHEN c.returned_at IS NOT NULL THEN 'restitue'
      WHEN c.return_override_at IS NOT NULL OR (d.v AND NOT EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id = c.id AND t.status <> 'Terminée')) THEN 'pret'
      WHEN c.quote_validated_at IS NOT NULL AND public.work_done(c.id) THEN CASE WHEN c.quality_checked_at IS NULL THEN 'controle' ELSE 'pret' END END v) g
    CROSS JOIN LATERAL public.billing_state(c.id) s
    WHERE c.closed_at IS NULL AND g.v IS NOT NULL);
END $$;

REVOKE ALL ON FUNCTION public.close_case(uuid,text), public.reopen_closed_case(uuid), public.delivery_board() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.close_case(uuid,text), public.reopen_closed_case(uuid), public.delivery_board() TO authenticated;
