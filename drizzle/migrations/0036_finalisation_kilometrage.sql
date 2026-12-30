-- Finalisation obligatoire du devis, conservation des pièces et kilométrage sur la facture.
-- Ajouts uniquement : les devis déjà envoyés, acceptés ou facturés ne changent pas.
CREATE FUNCTION pg_temp.patch(f regprocedure, old text, new text, n integer DEFAULT 1) RETURNS void LANGUAGE plpgsql AS $$
DECLARE src text := pg_get_functiondef(f); found integer := (length(src) - length(replace(src, old, ''))) / length(old);
BEGIN
  IF found <> n THEN RAISE EXCEPTION '% : passage trouvé % fois au lieu de % : %', f, found, n, left(old, 80); END IF;
  EXECUTE replace(src, old, new);
END $$;

-- 1. Devis finalisé : contenu figé et PDF unique, archivé avec son empreinte.
ALTER TABLE public.quotes
  ADD COLUMN finalized_at timestamptz,
  ADD COLUMN finalized_by uuid,
  ADD COLUMN final_path text NOT NULL DEFAULT '' CHECK (length(final_path) <= 300),
  ADD COLUMN final_sha256 text NOT NULL DEFAULT '' CHECK (final_sha256 ~ '^([0-9a-f]{64})?$'),
  ADD COLUMN final_slot jsonb,
  DROP CONSTRAINT quotes_status_check,
  ADD CONSTRAINT quotes_status_check CHECK (status IN ('Brouillon', 'Finalisé', 'Envoyé', 'Accepté', 'Refusé', 'Annulé', 'Remplacé', 'Facturé')),
  ADD CONSTRAINT quotes_final_check CHECK (status <> 'Finalisé' OR (finalized_at IS NOT NULL AND finalized_by IS NOT NULL AND final_path <> '' AND final_sha256 <> '' AND final_slot IS NOT NULL));

/* Empreinte de tout ce que le client lira : la finalisation échoue si le devis change pendant la préparation du PDF. */
CREATE FUNCTION public.quote_key(q public.quotes) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT md5(jsonb_build_array(q.number, q.version, q.customer_name, q.customer_email, q.customer_address, q.vehicle, q.lines, q.vat_rate, q.insurance, q.template, (SELECT to_jsonb(s) FROM public.company_settings s WHERE s.id = 1))::text)
$$;
/* Contrôles avant finalisation. `bloquant` empêche la finalisation, `avertissement` demande seulement de vérifier. */
CREATE FUNCTION public.quote_issues(q public.quotes) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.cases; v_missing text[] := public.company_missing_fields(); r jsonb := '[]'; v_ht numeric; v_ttc numeric := public.document_ttc(q.lines, q.vat_rate);
  v_labour constant text := '^(T1|T2|T3|Peinture)$|main.d.œuvre';
BEGIN
  SELECT * INTO c FROM public.cases WHERE id = q.case_id;
  SELECT coalesce(sum(round((l->>'qty')::numeric * (l->>'unit_price')::numeric, 2)), 0) INTO v_ht FROM jsonb_array_elements(q.lines) l;
  IF c.returned_at IS NOT NULL OR c.closed_at IS NOT NULL THEN r := r || jsonb_build_object('code', 'dossier', 'level', 'bloquant', 'message', 'Ce dossier est clos'); END IF;
  IF btrim(q.customer_name) = '' THEN r := r || jsonb_build_object('code', 'client', 'level', 'bloquant', 'message', 'Nom du client'); END IF;
  IF btrim(q.customer_email) <> '' AND q.customer_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN r := r || jsonb_build_object('code', 'email', 'level', 'bloquant', 'message', 'Adresse e-mail du client invalide'); END IF;
  IF btrim(q.customer_email) = '' THEN r := r || jsonb_build_object('code', 'email', 'level', 'avertissement', 'message', 'Aucune adresse e-mail : ni envoi ni signature en ligne'); END IF;
  IF btrim(q.customer_address) = '' THEN r := r || jsonb_build_object('code', 'adresse', 'level', 'avertissement', 'message', 'Adresse du client absente'); END IF;
  IF c.vehicle_id IS NULL OR btrim(c.plate) = '' OR btrim(c.brand) = '' OR btrim(c.model) = '' OR btrim(q.vehicle) = '' THEN r := r || jsonb_build_object('code', 'vehicule', 'level', 'bloquant', 'message', 'Véhicule : fiche, immatriculation, marque et modèle'); END IF;
  IF jsonb_array_length(q.lines) = 0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(q.lines) l WHERE btrim(coalesce(l->>'label', '')) = '' OR (l->>'qty')::numeric <= 0) THEN r := r || jsonb_build_object('code', 'lignes', 'level', 'bloquant', 'message', 'Prestations : désignation et quantité de chaque ligne'); END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(q.lines) l WHERE coalesce(l->>'kind', '') <> 'Remise' AND (l->>'unit_price')::numeric = 0) THEN r := r || jsonb_build_object('code', 'prix', 'level', 'avertissement', 'message', 'Une ligne est à 0 €'); END IF;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(q.lines) l WHERE l->>'kind' ~* v_labour OR l->>'label' ~* v_labour) THEN r := r || jsonb_build_object('code', 'main_oeuvre', 'level', 'avertissement', 'message', 'Aucune ligne de main-d’œuvre'); END IF;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(q.lines) l WHERE l->>'kind' = 'Pièce') THEN r := r || jsonb_build_object('code', 'pieces', 'level', 'avertissement', 'message', 'Aucune pièce'); END IF;
  IF v_ht <= 0 OR v_ttc < v_ht THEN r := r || jsonb_build_object('code', 'montants', 'level', 'bloquant', 'message', 'Montants HT, TVA et TTC'); END IF;
  IF public.quote_valid_until(q) <= (now() AT TIME ZONE 'Europe/Paris')::date THEN r := r || jsonb_build_object('code', 'validite', 'level', 'bloquant', 'message', 'Les 30 jours de validité sont écoulés : préparez une nouvelle version'); END IF;
  IF array_length(v_missing, 1) > 0 THEN r := r || jsonb_build_object('code', 'entreprise', 'level', 'bloquant', 'message', 'Informations de l’entreprise : ' || array_to_string(v_missing, ', ')); END IF;
  RETURN r;
END $$;
/* Ce que le collaborateur vérifie, et ce que le serveur met en page. */
CREATE FUNCTION public.quote_finalization(p_quote uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quotes;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_billing() THEN RAISE EXCEPTION 'La finalisation est réservée au service administratif et à l’administrateur'; END IF;
  SELECT * INTO q FROM public.quotes WHERE id = p_quote;
  IF q.id IS NULL THEN RAISE EXCEPTION 'Devis introuvable'; END IF;
  RETURN jsonb_build_object('issues', public.quote_issues(q), 'quote', to_jsonb(q), 'key', public.quote_key(q), 'amount', public.document_ttc(q.lines, q.vat_rate), 'valid_until', public.quote_valid_until(q),
    'issuer', (SELECT to_jsonb(s) FROM public.company_settings s WHERE s.id = 1));
END $$;
/* PDF archivé : le devis devient « Finalisé ». Serveur uniquement ; les contrôles sont refaits sous verrou. */
CREATE FUNCTION public.quote_finalized(p_quote uuid, p_actor uuid, p_key text, p_path text, p_sha256 text, p_slot jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quotes; v_case uuid; v_block text;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = p_actor AND disabled_at IS NULL AND role IN ('responsable', 'administratif', 'super_admin')) THEN RAISE EXCEPTION 'La finalisation est réservée au service administratif et à l’administrateur'; END IF;
  SELECT case_id INTO v_case FROM public.quotes WHERE id = p_quote;
  PERFORM 1 FROM public.cases WHERE id = v_case FOR UPDATE;
  SELECT * INTO q FROM public.quotes WHERE id = p_quote FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'Devis introuvable'; END IF;
  IF q.status <> 'Brouillon' THEN RAISE EXCEPTION 'Ce devis est déjà « % »', q.status; END IF;
  IF public.quote_key(q) IS DISTINCT FROM p_key THEN RAISE EXCEPTION 'Le devis a changé pendant sa finalisation : vérifiez-le à nouveau'; END IF;
  SELECT string_agg(i->>'message', ' ; ') INTO v_block FROM jsonb_array_elements(public.quote_issues(q)) i WHERE i->>'level' = 'bloquant';
  IF v_block IS NOT NULL THEN RAISE EXCEPTION 'Impossible de finaliser le devis. À compléter : %', v_block; END IF;
  IF p_path NOT LIKE 'devis/' || q.number || '/final-%' OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id = 'archives' AND name = p_path) THEN RAISE EXCEPTION 'Le PDF finalisé n’est pas archivé'; END IF;
  UPDATE public.quotes SET status = 'Finalisé', finalized_at = now(), finalized_by = p_actor, final_path = p_path, final_sha256 = p_sha256, final_slot = p_slot WHERE id = q.id;
  INSERT INTO public.events(case_id, actor_id, title) VALUES (q.case_id, p_actor, 'Devis ' || q.number || ' finalisé · version ' || q.version || ' · ' || replace(to_char(public.document_ttc(q.lines, q.vat_rate), 'FM999999990.00'), '.', ',') || ' € TTC');
END $$;

-- 2. Transitions : plus aucun envoi ni accord sur un brouillon.
SELECT pg_temp.patch('public.guard_quote()', 'IF OLD.status <> ''Brouillon'' AND (NEW.lines, NEW.vat_rate, NEW.customer_name, NEW.vehicle, NEW.insurance) IS DISTINCT FROM (OLD.lines, OLD.vat_rate, OLD.customer_name, OLD.vehicle, OLD.insurance) THEN
      RAISE EXCEPTION ''Seul un devis en brouillon est modifiable : préparez une nouvelle version''; END IF;',
'IF OLD.status <> ''Brouillon'' AND (NEW.lines, NEW.vat_rate, NEW.customer_name, NEW.customer_email, NEW.customer_address, NEW.vehicle, NEW.insurance, NEW.template) IS DISTINCT FROM (OLD.lines, OLD.vat_rate, OLD.customer_name, OLD.customer_email, OLD.customer_address, OLD.vehicle, OLD.insurance, OLD.template) THEN
      RAISE EXCEPTION ''Seul un devis en brouillon est modifiable : préparez une nouvelle version''; END IF;
    IF (NEW.finalized_at, NEW.finalized_by, NEW.final_path, NEW.final_sha256, NEW.final_slot) IS DISTINCT FROM (OLD.finalized_at, OLD.finalized_by, OLD.final_path, OLD.final_sha256, OLD.final_slot) AND NOT (OLD.status = ''Brouillon'' AND NEW.status = ''Finalisé'') THEN
      RAISE EXCEPTION ''Le document finalisé ne se remplace pas''; END IF;');
SELECT pg_temp.patch('public.guard_quote()', 'WHEN ''Brouillon'' THEN NEW.status <> ''Facturé''',
  'WHEN ''Brouillon'' THEN NEW.status IN (''Finalisé'', ''Refusé'', ''Annulé'', ''Remplacé'') OR (NEW.status = ''Accepté'' AND OLD.external_reference <> '''') WHEN ''Finalisé'' THEN NEW.status IN (''Envoyé'', ''Accepté'', ''Refusé'', ''Annulé'', ''Remplacé'')');
SELECT pg_temp.patch('public.guard_quote()', 'RAISE EXCEPTION ''Un devis « % » ne peut pas devenir « % »'', OLD.status, NEW.status;', 'RAISE EXCEPTION ''Un devis « % » ne peut pas devenir « % »%'', OLD.status, NEW.status, CASE WHEN OLD.status = ''Brouillon'' THEN '' : finalisez-le d’abord'' ELSE '''' END;');
SELECT pg_temp.patch('public.guard_signed_quote()', 'NEW.status NOT IN (''Brouillon'', ''Envoyé'')', 'NEW.status NOT IN (''Brouillon'', ''Finalisé'', ''Envoyé'')');
SELECT pg_temp.patch('public.quote_action(text,uuid,jsonb)', 'IF q.status NOT IN (''Brouillon'', ''Envoyé'') THEN RAISE EXCEPTION ''Ce devis ne peut plus recevoir d''''accord''; END IF;',
  'IF q.status = ''Brouillon'' AND q.external_reference = '''' THEN RAISE EXCEPTION ''Finalisez le devis avant d’enregistrer l’accord du client''; END IF;
    IF q.status NOT IN (''Brouillon'', ''Finalisé'', ''Envoyé'') THEN RAISE EXCEPTION ''Ce devis ne peut plus recevoir d''''accord''; END IF;');
SELECT pg_temp.patch('public.quote_action(text,uuid,jsonb)', 'q.status NOT IN (''Brouillon'', ''Envoyé'') THEN RAISE EXCEPTION ''Ce devis ne peut plus être refusé''', 'q.status NOT IN (''Brouillon'', ''Finalisé'', ''Envoyé'') THEN RAISE EXCEPTION ''Ce devis ne peut plus être refusé''');
SELECT pg_temp.patch('public.quote_action(text,uuid,jsonb)', '(''Brouillon'', ''Envoyé'', ''Accepté'')', '(''Brouillon'', ''Finalisé'', ''Envoyé'', ''Accepté'')', 2);
SELECT pg_temp.patch('public.claim_quote_send(uuid)', '  IF q.status IN (''Brouillon'',''Envoyé'') AND', '  IF q.status=''Brouillon'' THEN RAISE EXCEPTION ''Finalisez le devis avant de l’envoyer''; END IF;
  IF EXISTS(SELECT 1 FROM public.signature_requests s WHERE s.quote_id=q.id AND s.status IN (''preparation'',''envoye'',''consulte'',''signe'')) THEN RAISE EXCEPTION ''Ce devis est déjà en cours de signature en ligne : relancez le client depuis la signature''; END IF;
  IF q.status IN (''Finalisé'',''Envoyé'') AND');
SELECT pg_temp.patch('public.finish_quote_send(uuid,uuid,text,text,text)', 'WHEN status=''Brouillon'' AND', 'WHEN status=''Finalisé'' AND');
SELECT pg_temp.patch('public.finish_quote_send(uuid,uuid,text,text,text)', '''Échec Brevo du devis ''', '''Échec de l’envoi du devis ''');
SELECT pg_temp.patch('public.finish_quote_send(uuid,uuid,text,text,text)', '''Résultat Brevo à vérifier pour le devis ''', '''Résultat d’envoi à vérifier pour le devis ''');
SELECT pg_temp.patch('public.finish_quote_send(uuid,uuid,text,text,text)', 'THEN ''brevo'' ELSE', 'THEN ''application'' ELSE');
SELECT pg_temp.patch('public.current_quote(uuid)', '''Envoyé'', ''Brouillon''', '''Envoyé'', ''Finalisé'', ''Brouillon''');
SELECT pg_temp.patch('public.quote_state_of(uuid)', 'WHEN q.status = ''Envoyé'' THEN ''envoye''', 'WHEN q.status = ''Envoyé'' THEN ''envoye'' WHEN q.status = ''Finalisé'' THEN ''finalise''');
SELECT pg_temp.patch('public.reception_check(uuid)', 'WHEN ''envoye'' THEN', 'WHEN ''finalise'' THEN ''Le devis est finalisé, il reste à obtenir l’accord du client.'' WHEN ''envoye'' THEN');
SELECT pg_temp.patch('public.case_status(public.cases)', 'WHEN ''brouillon'' THEN ''Devis en préparation''', 'WHEN ''brouillon'' THEN ''Devis en préparation'' WHEN ''finalise'' THEN ''Devis en préparation''');
SELECT pg_temp.patch('public.plan_quote_work(uuid,jsonb)', '(''Brouillon'', ''Envoyé'')', '(''Brouillon'', ''Finalisé'', ''Envoyé'')');
SELECT pg_temp.patch('public.quote_work(uuid)', '(''Brouillon'', ''Envoyé'')', '(''Brouillon'', ''Finalisé'', ''Envoyé'')');
SELECT pg_temp.patch('public.case_facts(uuid[])', '(''Brouillon'', ''Envoyé'')', '(''Brouillon'', ''Finalisé'', ''Envoyé'')');
SELECT pg_temp.patch('public.case_facts(uuid[])', '''Envoyé'', ''Brouillon''', '''Envoyé'', ''Finalisé'', ''Brouillon''');

-- 3. Durées de conservation : configurables, indicatives. Rien n'est jamais supprimé automatiquement.
CREATE TABLE public.retention_policies (
  kind text PRIMARY KEY CHECK (kind IN ('devis_signe', 'contrat', 'facture', 'etat_des_lieux', 'autre')),
  label text NOT NULL,
  years integer NOT NULL CHECK (years BETWEEN 1 AND 50),
  basis text NOT NULL DEFAULT '' CHECK (length(basis) <= 500),
  validated_at timestamptz,
  validated_by uuid
);
INSERT INTO public.retention_policies(kind, label, years, basis) VALUES
  ('devis_signe', 'Devis signés et dossiers de preuve', 5, 'Durée provisoire : prescription de droit commun, à faire valider'),
  ('contrat', 'Contrats et accords écrits', 5, 'Durée provisoire, à faire valider'),
  ('facture', 'Factures', 10, 'Pièces comptables, à faire valider'),
  ('etat_des_lieux', 'États des lieux signés', 5, 'Durée provisoire, à faire valider'),
  ('autre', 'Autres documents du dossier', 5, 'Durée provisoire, à faire valider');
/* Litige : les pièces du dossier se conservent sans limite tant que la mesure n'est pas levée. */
CREATE TABLE public.legal_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  released_by uuid, released_at timestamptz
);
CREATE UNIQUE INDEX legal_holds_active_idx ON public.legal_holds(case_id) WHERE released_at IS NULL;
ALTER TABLE public.retention_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legal_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.retention_policies, public.legal_holds FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.retention_policies, public.legal_holds TO authenticated, service_role;
CREATE POLICY retention_policies_read ON public.retention_policies FOR SELECT TO authenticated USING ((SELECT public.is_office()));
CREATE POLICY legal_holds_read ON public.legal_holds FOR SELECT TO authenticated USING ((SELECT public.is_office()));
CREATE FUNCTION public.save_retention(p_kind text, p_years integer, p_basis text, p_validated boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.my_role() IN ('responsable', 'super_admin'), false) THEN RAISE EXCEPTION 'Réservé à l’administrateur'; END IF;
  UPDATE public.retention_policies SET years = p_years, basis = left(btrim(coalesce(p_basis, '')), 500), validated_at = CASE WHEN p_validated THEN now() END, validated_by = CASE WHEN p_validated THEN auth.uid() END WHERE kind = p_kind;
  IF NOT FOUND THEN RAISE EXCEPTION 'Catégorie inconnue'; END IF;
END $$;
CREATE FUNCTION public.set_legal_hold(p_case uuid, p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_reason text := left(btrim(coalesce(p_reason, '')), 500);
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.my_role() IN ('responsable', 'super_admin'), false) THEN RAISE EXCEPTION 'Réservé à l’administrateur'; END IF;
  PERFORM 1 FROM public.cases WHERE id = p_case FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF v_reason = '' THEN
    UPDATE public.legal_holds SET released_at = now(), released_by = auth.uid() WHERE case_id = p_case AND released_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Aucune conservation prolongée sur ce dossier'; END IF;
    INSERT INTO public.events(case_id, actor_id, title) VALUES (p_case, auth.uid(), 'Conservation prolongée levée');
  ELSE
    INSERT INTO public.legal_holds(case_id, reason, created_by) VALUES (p_case, v_reason, auth.uid());
    INSERT INTO public.events(case_id, actor_id, title) VALUES (p_case, auth.uid(), 'Conservation prolongée · ' || v_reason);
  END IF;
END $$;

-- 4. Kilométrage sur la facture : repris du dossier, modifiable tant que la facture est en brouillon.
ALTER TABLE public.invoice_drafts ADD COLUMN mileage integer CHECK (mileage BETWEEN 1 AND 9999999);
ALTER TABLE public.invoices ADD COLUMN mileage integer CHECK (mileage BETWEEN 1 AND 9999999);
/* Relevé de l'état des lieux d'entrée, sinon celui déclaré à la création ; 0 signifie « non renseigné ». */
CREATE FUNCTION public.case_mileage(p_case uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN mileage BETWEEN 1 AND 9999999 THEN mileage::integer END FROM public.cases WHERE id = p_case
$$;
SELECT pg_temp.patch('public.invoice_draft_action(text,uuid,jsonb)', 'created_by,updated_by,template)', 'created_by,updated_by,template,mileage)', 2);
SELECT pg_temp.patch('public.invoice_draft_action(text,uuid,jsonb)', 'auth.uid(),auth.uid(),q.template)', 'auth.uid(),auth.uid(),q.template,public.case_mileage(q.case_id))');
SELECT pg_temp.patch('public.invoice_draft_action(text,uuid,jsonb)', 'auth.uid(),auth.uid(),v_tpl)', 'auth.uid(),auth.uid(),v_tpl,CASE WHEN p_data ? ''mileage'' THEN (p_data->>''mileage'')::integer ELSE public.case_mileage(c.id) END)');
SELECT pg_temp.patch('public.invoice_draft_action(text,uuid,jsonb)', '    ins := coalesce(p_data->''insurance'',''{}''::jsonb);', '    IF coalesce(p_data->>''mileage'', ''1'') !~ ''^\d{1,7}$'' OR (p_data->>''mileage'')::integer = 0 THEN RAISE EXCEPTION ''Kilométrage invalide''; END IF;
    ins := coalesce(p_data->''insurance'',''{}''::jsonb);');
SELECT pg_temp.patch('public.invoice_draft_action(text,uuid,jsonb)', 'ELSE template END,updated_by', 'ELSE template END,mileage=CASE WHEN p_data ? ''mileage'' THEN (p_data->>''mileage'')::integer ELSE mileage END,updated_by');
SELECT pg_temp.patch('public.invoice_draft_action(text,uuid,jsonb)', 'issuer,insurance,template)', 'issuer,insurance,template,mileage)');
SELECT pg_temp.patch('public.invoice_draft_action(text,uuid,jsonb)', 'd.insurance,d.template
', 'd.insurance,d.template,d.mileage
');
SELECT pg_temp.patch('public.quote_action_base(text,uuid,jsonb)', 'issuer,insurance,template)', 'issuer,insurance,template,mileage)');
SELECT pg_temp.patch('public.quote_action_base(text,uuid,jsonb)', 'q.insurance,q.template
', 'q.insurance,q.template,public.case_mileage(q.case_id)
');

REVOKE ALL ON FUNCTION public.quote_key(public.quotes), public.quote_issues(public.quotes), public.quote_finalization(uuid), public.quote_finalized(uuid,uuid,text,text,text,jsonb), public.save_retention(text,integer,text,boolean), public.set_legal_hold(uuid,text), public.case_mileage(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.quote_finalization(uuid), public.save_retention(text,integer,text,boolean), public.set_legal_hold(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.quote_finalized(uuid,uuid,text,text,text,jsonb) TO service_role;
