ALTER TABLE public.invoices ALTER COLUMN quote_id DROP NOT NULL;

CREATE TABLE public.invoice_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  quote_id uuid REFERENCES public.quotes(id),
  customer_name text NOT NULL,
  customer_email text NOT NULL DEFAULT '',
  customer_address text NOT NULL DEFAULT '',
  vehicle text NOT NULL DEFAULT '',
  lines jsonb NOT NULL,
  vat_rate numeric NOT NULL DEFAULT 20,
  insurance jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoice_drafts_case_idx ON public.invoice_drafts (case_id);
CREATE UNIQUE INDEX invoice_drafts_quote_key ON public.invoice_drafts (quote_id) WHERE quote_id IS NOT NULL;
CREATE INDEX invoice_drafts_updated_idx ON public.invoice_drafts (updated_at DESC, id);
GRANT SELECT ON public.invoice_drafts TO authenticated;
GRANT ALL ON public.invoice_drafts TO service_role;
ALTER TABLE public.invoice_drafts ENABLE ROW LEVEL SECURITY;
CREATE POLICY invoice_drafts_office_read ON public.invoice_drafts FOR SELECT TO authenticated USING ((SELECT public.is_office()));

CREATE OR REPLACE FUNCTION public.invoice_draft_action(p_action text, p_id uuid, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE d public.invoice_drafts; q public.quotes; c public.cases; result uuid; missing text[]; ins jsonb; v_ded numeric; v_cov numeric; v_number text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'Les devis et factures sont réservés à l''administrateur'; END IF;

  IF p_action = 'from_quote' THEN
    SELECT * INTO q FROM public.quotes WHERE id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Devis introuvable'; END IF;
    IF EXISTS(SELECT 1 FROM public.invoices i WHERE i.quote_id=q.id) THEN RAISE EXCEPTION 'Ce devis est déjà facturé'; END IF;
    SELECT id INTO result FROM public.invoice_drafts WHERE quote_id=q.id;
    IF result IS NOT NULL THEN RETURN result; END IF;
    IF q.status<>'Accepté' THEN RAISE EXCEPTION 'Seul un devis accepté peut être converti en facture'; END IF;
    INSERT INTO public.invoice_drafts(case_id,quote_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,insurance,created_by,updated_by)
    VALUES(q.case_id,q.id,q.customer_name,q.customer_email,q.customer_address,q.vehicle,q.lines,q.vat_rate,q.insurance,auth.uid(),auth.uid()) RETURNING id INTO result;
    INSERT INTO public.events(case_id,actor_id,title) VALUES(q.case_id,auth.uid(),'Facture brouillon créée depuis le devis '||q.number);
    RETURN result;
  END IF;

  IF p_action = 'save' THEN
    IF length(trim(coalesce(p_data->>'customer_name','')))=0 THEN RAISE EXCEPTION 'Renseignez le client'; END IF;
    IF jsonb_typeof(p_data->'lines')<>'array' OR jsonb_array_length(p_data->'lines')=0 THEN RAISE EXCEPTION 'Ajoutez au moins une ligne'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'lines') l WHERE length(trim(coalesce(l->>'label','')))=0 OR (l->>'qty')::numeric<=0
       OR (coalesce(l->>'kind','')='Remise' AND (l->>'unit_price')::numeric>0)
       OR (coalesce(l->>'kind','')<>'Remise' AND (l->>'unit_price')::numeric<0)) THEN RAISE EXCEPTION 'Ligne de facture invalide'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'lines') l WHERE l ? 'vat_rate' AND (jsonb_typeof(l->'vat_rate')<>'number' OR (l->>'vat_rate')::numeric<0 OR (l->>'vat_rate')::numeric>100)) THEN RAISE EXCEPTION 'Taux de TVA invalide'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'lines') l WHERE l ? 'cost' AND (jsonb_typeof(l->'cost')<>'number' OR (l->>'cost')::numeric<0)) THEN RAISE EXCEPTION 'Prix d''achat invalide'; END IF;
    IF (SELECT sum(round((l->>'qty')::numeric*(l->>'unit_price')::numeric,2)) FROM jsonb_array_elements(p_data->'lines') l) < 0 THEN RAISE EXCEPTION 'Le total de la facture ne peut pas être négatif'; END IF;
    ins := coalesce(p_data->'insurance','{}'::jsonb);
    IF jsonb_typeof(ins)<>'object' THEN RAISE EXCEPTION 'Informations d''assurance invalides'; END IF;
    BEGIN
      v_ded := coalesce(nullif(ins->>'deductible','')::numeric,0);
      v_cov := coalesce(nullif(ins->>'covered','')::numeric,0);
    EXCEPTION WHEN others THEN RAISE EXCEPTION 'Montant d''assurance invalide';
    END;
    IF v_ded<0 OR v_cov<0 THEN RAISE EXCEPTION 'Montant d''assurance invalide'; END IF;
    IF v_cov > public.document_ttc(p_data->'lines', coalesce((p_data->>'vat_rate')::numeric,20)) THEN RAISE EXCEPTION 'La prise en charge de l''assurance dépasse le total de la facture'; END IF;
    ins := jsonb_build_object('name',left(btrim(coalesce(ins->>'name','')),120),'claim_number',left(btrim(coalesce(ins->>'claim_number','')),80),'deductible',round(v_ded,2),'covered',round(v_cov,2));
    IF p_id IS NULL THEN
      SELECT * INTO c FROM public.cases WHERE id=(p_data->>'case_id')::uuid;
      IF NOT FOUND THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
      INSERT INTO public.invoice_drafts(case_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,insurance,created_by,updated_by)
      VALUES(c.id,p_data->>'customer_name',coalesce(p_data->>'customer_email',''),coalesce(p_data->>'customer_address',''),c.brand||' '||c.model||' · '||c.plate,p_data->'lines',coalesce((p_data->>'vat_rate')::numeric,20),ins,auth.uid(),auth.uid()) RETURNING id INTO result;
      INSERT INTO public.events(case_id,actor_id,title) VALUES(c.id,auth.uid(),'Facture brouillon créée sans devis');
      RETURN result;
    END IF;
    SELECT * INTO d FROM public.invoice_drafts WHERE id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Brouillon de facture introuvable'; END IF;
    UPDATE public.invoice_drafts SET customer_name=p_data->>'customer_name',customer_email=coalesce(p_data->>'customer_email',''),customer_address=coalesce(p_data->>'customer_address',''),lines=p_data->'lines',vat_rate=coalesce((p_data->>'vat_rate')::numeric,20),insurance=ins,updated_by=auth.uid(),updated_at=now() WHERE id=d.id;
    INSERT INTO public.events(case_id,actor_id,title) VALUES(d.case_id,auth.uid(),'Facture brouillon modifiée');
    RETURN d.id;
  END IF;

  SELECT * INTO d FROM public.invoice_drafts WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Brouillon de facture introuvable'; END IF;

  IF p_action = 'delete' THEN
    DELETE FROM public.invoice_drafts WHERE id=d.id;
    INSERT INTO public.events(case_id,actor_id,title) VALUES(d.case_id,auth.uid(),'Facture brouillon supprimée');
    RETURN d.id;
  ELSIF p_action = 'issue' THEN
    missing := public.company_missing_fields();
    IF array_length(missing, 1) > 0 THEN
      RAISE EXCEPTION 'Complétez les informations de l''entreprise avant facturation : %', array_to_string(missing, ', ');
    END IF;
    IF d.quote_id IS NOT NULL THEN
      SELECT * INTO q FROM public.quotes WHERE id=d.quote_id FOR UPDATE;
      IF EXISTS(SELECT 1 FROM public.invoices i WHERE i.quote_id=d.quote_id) THEN RAISE EXCEPTION 'Ce devis est déjà facturé'; END IF;
      IF q.status<>'Accepté' THEN RAISE EXCEPTION 'Seul un devis accepté peut être facturé'; END IF;
    END IF;
    INSERT INTO public.invoices(quote_id,case_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,issued_by,issuer,insurance)
    SELECT d.quote_id,d.case_id,d.customer_name,d.customer_email,d.customer_address,d.vehicle,d.lines,d.vat_rate,auth.uid(),to_jsonb(cs),d.insurance
    FROM public.company_settings cs WHERE cs.id=1 RETURNING id, number INTO result, v_number;
    IF result IS NULL THEN RAISE EXCEPTION 'Informations de l''entreprise introuvables'; END IF;
    IF d.quote_id IS NOT NULL THEN
      UPDATE public.quotes SET status='Facturé' WHERE id=d.quote_id;
      INSERT INTO public.events(case_id,actor_id,title) VALUES(d.case_id,auth.uid(),'Facture '||v_number||' émise depuis le devis '||q.number);
    ELSE
      INSERT INTO public.events(case_id,actor_id,title) VALUES(d.case_id,auth.uid(),'Facture '||v_number||' émise sans devis');
    END IF;
    DELETE FROM public.invoice_drafts WHERE id=d.id;
    RETURN result;
  END IF;
  RAISE EXCEPTION 'Action inconnue';
END $function$;
REVOKE EXECUTE ON FUNCTION public.invoice_draft_action(text, uuid, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.invoice_draft_action(text, uuid, jsonb) TO authenticated, service_role;