CREATE TABLE public.company_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  company_name text NOT NULL DEFAULT 'Carrosserie de Vendeville',
  address text NOT NULL DEFAULT '21 rue de Faches, 59175 Vendeville',
  legal_form text NOT NULL DEFAULT '',
  capital text NOT NULL DEFAULT '',
  siret text NOT NULL DEFAULT '',
  vat_number text NOT NULL DEFAULT '',
  insurance text NOT NULL DEFAULT '',
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.company_settings (id) VALUES (1);
GRANT SELECT ON public.company_settings TO authenticated;
GRANT ALL ON public.company_settings TO service_role;
ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY company_settings_office_read ON public.company_settings FOR SELECT TO authenticated USING ((SELECT public.is_office()));

ALTER TABLE public.quotes
  ADD COLUMN send_status text NOT NULL DEFAULT '',
  ADD COLUMN send_error text NOT NULL DEFAULT '',
  ADD COLUMN send_provider_id text NOT NULL DEFAULT '',
  ADD COLUMN send_attempted_at timestamptz,
  ADD COLUMN send_attempt_id uuid,
  ADD COLUMN send_origin text NOT NULL DEFAULT '',
  ADD COLUMN sent_by uuid,
  ADD COLUMN accepted_by uuid,
  ADD COLUMN accepted_proof_path text NOT NULL DEFAULT '';
ALTER TABLE public.invoices ADD COLUMN issuer jsonb NOT NULL DEFAULT '{}'::jsonb;

UPDATE public.quotes q
SET send_origin = CASE WHEN EXISTS (
  SELECT 1 FROM public.events e
  WHERE e.case_id = q.case_id AND e.title = 'Devis ' || q.number || ' envoyé au client · mode test'
) THEN 'test' ELSE 'unknown' END,
send_status = CASE WHEN EXISTS (
  SELECT 1 FROM public.events e
  WHERE e.case_id = q.case_id AND e.title = 'Devis ' || q.number || ' envoyé au client · mode test'
) THEN 'Mode test' ELSE 'Envoi non vérifié' END
WHERE q.sent_at IS NOT NULL;

ALTER TABLE public.quotes ADD CONSTRAINT quotes_send_status_check
  CHECK (send_status IN ('', 'Mode test', 'Envoi non vérifié', 'En cours', 'Envoyé', 'Échec', 'Résultat à vérifier'));

CREATE OR REPLACE FUNCTION public.company_missing_fields()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN nullif(btrim(company_name), '') IS NULL THEN 'Société' END,
    CASE WHEN nullif(btrim(address), '') IS NULL THEN 'Adresse' END,
    CASE WHEN nullif(btrim(legal_form), '') IS NULL THEN 'Forme juridique' END,
    CASE WHEN nullif(btrim(capital), '') IS NULL THEN 'Capital' END,
    CASE WHEN nullif(btrim(siret), '') IS NULL THEN 'SIRET' END,
    CASE WHEN nullif(btrim(vat_number), '') IS NULL THEN 'TVA intracommunautaire' END,
    CASE WHEN nullif(btrim(insurance), '') IS NULL THEN 'Assurance professionnelle' END
  ], NULL) FROM public.company_settings WHERE id = 1;
$$;
REVOKE EXECUTE ON FUNCTION public.company_missing_fields() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_missing_fields() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.save_company_settings(p_data jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'responsable') THEN
    RAISE EXCEPTION 'Réservé au responsable';
  END IF;
  IF nullif(btrim(coalesce(p_data->>'siret', '')), '') IS NOT NULL
     AND btrim(p_data->>'siret') !~ '^[0-9]{14}$' THEN
    RAISE EXCEPTION 'Le SIRET doit contenir exactement 14 chiffres';
  END IF;
  UPDATE public.company_settings SET
    company_name = btrim(coalesce(p_data->>'company_name', '')),
    address = btrim(coalesce(p_data->>'address', '')),
    legal_form = btrim(coalesce(p_data->>'legal_form', '')),
    capital = btrim(coalesce(p_data->>'capital', '')),
    siret = btrim(coalesce(p_data->>'siret', '')),
    vat_number = btrim(coalesce(p_data->>'vat_number', '')),
    insurance = btrim(coalesce(p_data->>'insurance', '')),
    updated_by = auth.uid(),
    updated_at = now()
  WHERE id = 1;
END $$;
REVOKE EXECUTE ON FUNCTION public.save_company_settings(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_company_settings(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.quote_action(p_action text, p_id uuid, p_data jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quotes; c public.cases; result uuid; missing text[];
BEGIN
  IF NOT public.is_office() THEN RAISE EXCEPTION 'Accès réservé à l''accueil et au responsable'; END IF;
  IF p_action = 'save' THEN
    IF length(trim(coalesce(p_data->>'customer_name','')))=0 THEN RAISE EXCEPTION 'Renseignez le client'; END IF;
    IF jsonb_typeof(p_data->'lines')<>'array' OR jsonb_array_length(p_data->'lines')=0 THEN RAISE EXCEPTION 'Ajoutez au moins une ligne'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'lines') l WHERE length(trim(coalesce(l->>'label','')))=0 OR (l->>'qty')::numeric<=0 OR (l->>'unit_price')::numeric<0) THEN RAISE EXCEPTION 'Ligne de devis invalide'; END IF;
    IF p_id IS NULL THEN
      SELECT * INTO c FROM public.cases WHERE id=(p_data->>'case_id')::uuid;
      IF NOT FOUND THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
      INSERT INTO public.quotes(case_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,created_by)
      VALUES(c.id,p_data->>'customer_name',coalesce(p_data->>'customer_email',''),coalesce(p_data->>'customer_address',''),c.brand||' '||c.model||' · '||c.plate,p_data->'lines',coalesce((p_data->>'vat_rate')::numeric,20),auth.uid()) RETURNING id INTO result;
      INSERT INTO public.events(case_id,actor_id,title) SELECT c.id,auth.uid(),'Devis créé · '||number FROM public.quotes WHERE id=result;
      RETURN result;
    END IF;
    SELECT * INTO q FROM public.quotes WHERE id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Devis introuvable'; END IF;
    IF q.status<>'Brouillon' THEN RAISE EXCEPTION 'Seul un devis en brouillon est modifiable'; END IF;
    UPDATE public.quotes SET customer_name=p_data->>'customer_name',customer_email=coalesce(p_data->>'customer_email',''),customer_address=coalesce(p_data->>'customer_address',''),lines=p_data->'lines',vat_rate=coalesce((p_data->>'vat_rate')::numeric,20) WHERE id=q.id;
    RETURN q.id;
  END IF;

  SELECT * INTO q FROM public.quotes WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Devis introuvable'; END IF;

  IF p_action='accept' THEN
    IF q.status NOT IN ('Brouillon','Envoyé') THEN RAISE EXCEPTION 'Ce devis ne peut plus recevoir d''accord'; END IF;
    IF coalesce(p_data->>'method','') NOT IN ('Signature','Téléphone','E-mail','En personne','Courrier') THEN RAISE EXCEPTION 'Mode d''acceptation invalide'; END IF;
    UPDATE public.quotes SET status='Accepté',accepted_at=now(),accepted_method=p_data->>'method',accepted_by=auth.uid(),accepted_proof_path=left(coalesce(p_data->>'proof_path',''),500) WHERE id=q.id;
    UPDATE public.cases SET quote_reference=q.number,quote_validated_at=now(),quote_method=p_data->>'method',quote_validated_by=auth.uid() WHERE id=q.case_id;
    INSERT INTO public.notifications(case_id,title) VALUES(q.case_id,'Devis '||q.number||' accepté · démarrage des travaux autorisé');
    INSERT INTO public.events(case_id,actor_id,title) VALUES(q.case_id,auth.uid(),'Devis '||q.number||' accepté · '||(p_data->>'method'));
  ELSIF p_action='refuse' THEN
    IF q.status NOT IN ('Brouillon','Envoyé') THEN RAISE EXCEPTION 'Ce devis ne peut plus être refusé'; END IF;
    UPDATE public.quotes SET status='Refusé' WHERE id=q.id;
    INSERT INTO public.events(case_id,actor_id,title) VALUES(q.case_id,auth.uid(),'Devis '||q.number||' refusé · validation du dossier inchangée');
  ELSIF p_action='invoice' THEN
    SELECT i.id INTO result FROM public.invoices i WHERE i.quote_id=q.id;
    IF result IS NOT NULL THEN RETURN result; END IF;
    IF q.status<>'Accepté' THEN RAISE EXCEPTION 'Seul un devis accepté peut être facturé'; END IF;
    missing := public.company_missing_fields();
    IF array_length(missing, 1) > 0 THEN
      RAISE EXCEPTION 'Complétez les informations de l''entreprise avant facturation : %', array_to_string(missing, ', ');
    END IF;
    INSERT INTO public.invoices(quote_id,case_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,issued_by,issuer)
    SELECT q.id,q.case_id,q.customer_name,q.customer_email,q.customer_address,q.vehicle,q.lines,q.vat_rate,auth.uid(),to_jsonb(cs)
    FROM public.company_settings cs WHERE cs.id=1 RETURNING id INTO result;
    UPDATE public.quotes SET status='Facturé' WHERE id=q.id;
    INSERT INTO public.events(case_id,actor_id,title) SELECT q.case_id,auth.uid(),'Facture '||number||' émise depuis le devis '||q.number FROM public.invoices WHERE id=result;
    RETURN result;
  ELSE RAISE EXCEPTION 'Action inconnue'; END IF;
  RETURN q.id;
END $$;
REVOKE EXECUTE ON FUNCTION public.quote_action(text,uuid,jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.quote_action(text,uuid,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.claim_quote_send(p_quote uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quotes; attempt uuid; missing text[];
BEGIN
  IF NOT public.is_office() THEN RAISE EXCEPTION 'Accès réservé à l''accueil et au responsable'; END IF;
  SELECT * INTO q FROM public.quotes WHERE id=p_quote FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Devis introuvable'; END IF;
  IF q.status='Refusé' THEN RAISE EXCEPTION 'Un devis refusé ne peut pas être envoyé'; END IF;
  missing := public.company_missing_fields();
  IF array_length(missing, 1) > 0 THEN
    RETURN jsonb_build_object('status','unavailable','missing',to_jsonb(missing));
  END IF;
  IF q.send_status='En cours' AND q.send_attempted_at > now() - interval '10 minutes' THEN
    RETURN jsonb_build_object('status','in_progress');
  END IF;
  IF q.send_status='En cours' THEN
    UPDATE public.quotes SET send_status='Résultat à vérifier',send_error='Le résultat de l''envoi précédent doit être vérifié avant toute relance.' WHERE id=q.id;
    RETURN jsonb_build_object('status','uncertain');
  END IF;
  IF q.send_status='Résultat à vérifier' THEN
    RETURN jsonb_build_object('status','uncertain');
  END IF;
  IF q.customer_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    UPDATE public.quotes SET send_status='Échec',send_error='Adresse e-mail du client manquante ou invalide.' WHERE id=q.id;
    RETURN jsonb_build_object('status','error','message','Adresse e-mail du client manquante ou invalide.');
  END IF;
  attempt := gen_random_uuid();
  UPDATE public.quotes SET send_status='En cours',send_attempted_at=now(),send_attempt_id=attempt,send_error='' WHERE id=q.id;
  RETURN jsonb_build_object(
    'status','send','attempt_id',attempt,'quote',to_jsonb(q),
    'issuer',(SELECT to_jsonb(cs) FROM public.company_settings cs WHERE cs.id=1)
  );
END $$;
REVOKE EXECUTE ON FUNCTION public.claim_quote_send(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.claim_quote_send(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.finish_quote_send(
  p_quote uuid,p_attempt uuid,p_status text,p_provider_id text DEFAULT '',p_error text DEFAULT ''
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quotes;
BEGIN
  IF NOT public.is_office() THEN RAISE EXCEPTION 'Accès réservé à l''accueil et au responsable'; END IF;
  IF p_status NOT IN ('Envoyé','Échec','Résultat à vérifier') THEN RAISE EXCEPTION 'Résultat d''envoi invalide'; END IF;
  UPDATE public.quotes SET
    send_status=p_status,
    sent_at=CASE WHEN p_status='Envoyé' THEN now() ELSE sent_at END,
    sent_by=CASE WHEN p_status='Envoyé' THEN auth.uid() ELSE sent_by END,
    send_origin=CASE WHEN p_status='Envoyé' THEN 'brevo' ELSE send_origin END,
    send_provider_id=CASE WHEN p_status='Envoyé' THEN left(coalesce(p_provider_id,''),200) ELSE send_provider_id END,
    send_error=CASE WHEN p_status='Envoyé' THEN '' ELSE left(coalesce(p_error,''),500) END,
    status=CASE WHEN status='Brouillon' AND p_status='Envoyé' THEN 'Envoyé' ELSE status END
  WHERE id=p_quote AND send_status='En cours' AND send_attempt_id=p_attempt
  RETURNING * INTO q;
  IF q.id IS NOT NULL THEN
    INSERT INTO public.events(case_id,actor_id,title) VALUES(q.case_id,auth.uid(),
      CASE p_status WHEN 'Envoyé' THEN 'Devis '||q.number||' accepté par Brevo pour '||q.customer_email
      WHEN 'Échec' THEN 'Échec Brevo du devis '||q.number
      ELSE 'Résultat Brevo à vérifier pour le devis '||q.number END);
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.finish_quote_send(uuid,uuid,text,text,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.finish_quote_send(uuid,uuid,text,text,text) TO authenticated;
