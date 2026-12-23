ALTER TABLE public.quotes ADD COLUMN insurance jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.invoices ADD COLUMN insurance jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.service_rates ADD COLUMN category text NOT NULL DEFAULT 'Carrosserie';
ALTER TABLE public.service_rates ADD CONSTRAINT service_rates_category_check CHECK (category IN ('Carrosserie','Mécanique','Pare-brise','Autre'));
ALTER TABLE public.service_rates DROP CONSTRAINT service_rates_pricing_check;
ALTER TABLE public.service_rates ADD CONSTRAINT service_rates_pricing_check CHECK (pricing IN ('Horaire','Forfait','Unitaire'));

CREATE OR REPLACE FUNCTION public.save_service_rate(p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE k text; result uuid; v_label text; v_price numeric; v_vat numeric; v_from date; v_category text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'responsable') THEN
    RAISE EXCEPTION 'La grille tarifaire est réservée au responsable';
  END IF;
  v_label := btrim(coalesce(p_data->>'label', ''));
  IF length(v_label) = 0 OR length(v_label) > 120 THEN RAISE EXCEPTION 'Renseignez le nom de la prestation'; END IF;
  IF coalesce(p_data->>'pricing', '') NOT IN ('Horaire','Forfait','Unitaire') THEN RAISE EXCEPTION 'Type de tarif invalide'; END IF;
  IF coalesce(p_data->>'audience', '') NOT IN ('Tous','Particulier','Professionnel','Assurance') THEN RAISE EXCEPTION 'Clientèle invalide'; END IF;
  v_category := coalesce(nullif(p_data->>'category', ''), 'Carrosserie');
  IF v_category NOT IN ('Carrosserie','Mécanique','Pare-brise','Autre') THEN RAISE EXCEPTION 'Activité invalide'; END IF;
  BEGIN
    v_price := (p_data->>'price')::numeric;
    v_vat := (p_data->>'vat_rate')::numeric;
    v_from := (p_data->>'effective_from')::date;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Tarif, TVA ou date invalide';
  END;
  IF v_price IS NULL OR v_price < 0 OR v_price > 1000000 THEN RAISE EXCEPTION 'Tarif HT invalide'; END IF;
  IF v_vat IS NULL OR v_vat < 0 OR v_vat > 100 THEN RAISE EXCEPTION 'Taux de TVA invalide'; END IF;
  IF v_from IS NULL THEN RAISE EXCEPTION 'Renseignez la date d''entrée en vigueur'; END IF;
  k := nullif(btrim(coalesce(p_data->>'service_key', '')), '');
  IF k IS NULL THEN
    k := 'P-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  ELSIF NOT EXISTS (SELECT 1 FROM public.service_rates WHERE service_key = k) THEN
    RAISE EXCEPTION 'Prestation introuvable';
  END IF;
  INSERT INTO public.service_rates (service_key, label, pricing, price, vat_rate, audience, active, effective_from, created_by, category)
  VALUES (k, v_label, p_data->>'pricing', round(v_price, 2), v_vat, p_data->>'audience',
          coalesce((p_data->>'active')::boolean, true), v_from, auth.uid(), v_category)
  RETURNING id INTO result;
  RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.quote_action(p_action text, p_id uuid, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE q public.quotes; c public.cases; result uuid; missing text[]; ins jsonb; v_ded numeric; v_cov numeric;
BEGIN
  IF NOT public.is_office() THEN RAISE EXCEPTION 'Accès réservé à l''accueil et au responsable'; END IF;
  IF p_action = 'save' THEN
    IF length(trim(coalesce(p_data->>'customer_name','')))=0 THEN RAISE EXCEPTION 'Renseignez le client'; END IF;
    IF jsonb_typeof(p_data->'lines')<>'array' OR jsonb_array_length(p_data->'lines')=0 THEN RAISE EXCEPTION 'Ajoutez au moins une ligne'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'lines') l WHERE length(trim(coalesce(l->>'label','')))=0 OR (l->>'qty')::numeric<=0
       OR (coalesce(l->>'kind','')='Remise' AND (l->>'unit_price')::numeric>0)
       OR (coalesce(l->>'kind','')<>'Remise' AND (l->>'unit_price')::numeric<0)) THEN RAISE EXCEPTION 'Ligne de devis invalide'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'lines') l WHERE l ? 'vat_rate' AND (jsonb_typeof(l->'vat_rate')<>'number' OR (l->>'vat_rate')::numeric<0 OR (l->>'vat_rate')::numeric>100)) THEN RAISE EXCEPTION 'Taux de TVA invalide'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'lines') l WHERE l ? 'cost' AND (jsonb_typeof(l->'cost')<>'number' OR (l->>'cost')::numeric<0)) THEN RAISE EXCEPTION 'Prix d''achat invalide'; END IF;
    IF (SELECT sum(round((l->>'qty')::numeric*(l->>'unit_price')::numeric,2)) FROM jsonb_array_elements(p_data->'lines') l) < 0 THEN RAISE EXCEPTION 'Le total du devis ne peut pas être négatif'; END IF;
    ins := coalesce(p_data->'insurance','{}'::jsonb);
    IF jsonb_typeof(ins)<>'object' THEN RAISE EXCEPTION 'Informations d''assurance invalides'; END IF;
    BEGIN
      v_ded := coalesce(nullif(ins->>'deductible','')::numeric,0);
      v_cov := coalesce(nullif(ins->>'covered','')::numeric,0);
    EXCEPTION WHEN others THEN RAISE EXCEPTION 'Montant d''assurance invalide';
    END;
    IF v_ded<0 OR v_cov<0 THEN RAISE EXCEPTION 'Montant d''assurance invalide'; END IF;
    IF v_cov > public.document_ttc(p_data->'lines', coalesce((p_data->>'vat_rate')::numeric,20)) THEN RAISE EXCEPTION 'La prise en charge de l''assurance dépasse le total du devis'; END IF;
    ins := jsonb_build_object('name',left(btrim(coalesce(ins->>'name','')),120),'claim_number',left(btrim(coalesce(ins->>'claim_number','')),80),'deductible',round(v_ded,2),'covered',round(v_cov,2));
    IF p_id IS NULL THEN
      SELECT * INTO c FROM public.cases WHERE id=(p_data->>'case_id')::uuid;
      IF NOT FOUND THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
      INSERT INTO public.quotes(case_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,created_by,insurance)
      VALUES(c.id,p_data->>'customer_name',coalesce(p_data->>'customer_email',''),coalesce(p_data->>'customer_address',''),c.brand||' '||c.model||' · '||c.plate,p_data->'lines',coalesce((p_data->>'vat_rate')::numeric,20),auth.uid(),ins) RETURNING id INTO result;
      INSERT INTO public.events(case_id,actor_id,title) SELECT c.id,auth.uid(),'Devis créé · '||number FROM public.quotes WHERE id=result;
      RETURN result;
    END IF;
    SELECT * INTO q FROM public.quotes WHERE id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Devis introuvable'; END IF;
    IF q.status<>'Brouillon' THEN RAISE EXCEPTION 'Seul un devis en brouillon est modifiable'; END IF;
    UPDATE public.quotes SET customer_name=p_data->>'customer_name',customer_email=coalesce(p_data->>'customer_email',''),customer_address=coalesce(p_data->>'customer_address',''),lines=p_data->'lines',vat_rate=coalesce((p_data->>'vat_rate')::numeric,20),insurance=ins WHERE id=q.id;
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
    INSERT INTO public.invoices(quote_id,case_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,issued_by,issuer,insurance)
    SELECT q.id,q.case_id,q.customer_name,q.customer_email,q.customer_address,q.vehicle,q.lines,q.vat_rate,auth.uid(),to_jsonb(cs),q.insurance
    FROM public.company_settings cs WHERE cs.id=1 RETURNING id INTO result;
    UPDATE public.quotes SET status='Facturé' WHERE id=q.id;
    INSERT INTO public.events(case_id,actor_id,title) SELECT q.case_id,auth.uid(),'Facture '||number||' émise depuis le devis '||q.number FROM public.invoices WHERE id=result;
    RETURN result;
  ELSE RAISE EXCEPTION 'Action inconnue'; END IF;
  RETURN q.id;
END $function$;