CREATE SEQUENCE public.quote_seq;
CREATE SEQUENCE public.invoice_seq;
CREATE TABLE public.quotes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 number text NOT NULL UNIQUE DEFAULT ('D-'||to_char(now(),'YYYY')||'-'||lpad(nextval('public.quote_seq')::text,4,'0')),
 case_id uuid NOT NULL REFERENCES public.cases(id),
 customer_name text NOT NULL,
 customer_email text NOT NULL DEFAULT '',
 customer_address text NOT NULL DEFAULT '',
 vehicle text NOT NULL DEFAULT '',
 lines jsonb NOT NULL DEFAULT '[]'::jsonb,
 vat_rate numeric NOT NULL DEFAULT 20,
 status text NOT NULL DEFAULT 'Brouillon',
 accepted_at timestamptz, accepted_method text, sent_at timestamptz,
 created_by uuid, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quotes_case_idx ON public.quotes(case_id);
CREATE TABLE public.invoices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 number text NOT NULL UNIQUE DEFAULT ('F-'||to_char(now(),'YYYY')||'-'||lpad(nextval('public.invoice_seq')::text,4,'0')),
 quote_id uuid NOT NULL UNIQUE REFERENCES public.quotes(id),
 case_id uuid NOT NULL REFERENCES public.cases(id),
 customer_name text NOT NULL, customer_email text NOT NULL DEFAULT '', customer_address text NOT NULL DEFAULT '',
 vehicle text NOT NULL DEFAULT '', lines jsonb NOT NULL, vat_rate numeric NOT NULL,
 issued_by uuid, issued_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoices_case_idx ON public.invoices(case_id);
ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
CREATE POLICY quotes_office_read ON public.quotes FOR SELECT TO authenticated USING ((SELECT public.is_office()));
CREATE POLICY invoices_office_read ON public.invoices FOR SELECT TO authenticated USING ((SELECT public.is_office()));

CREATE OR REPLACE FUNCTION public.quote_action(p_action text, p_id uuid, p_data jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quotes; c public.cases; result uuid;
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
  IF q.status<>'Brouillon' THEN RAISE EXCEPTION 'Ce devis n''est plus en brouillon'; END IF;
  IF coalesce(p_data->>'method','') NOT IN ('Signature','Téléphone','E-mail','En personne') THEN RAISE EXCEPTION 'Mode d''acceptation invalide'; END IF;
  UPDATE public.quotes SET status='Accepté',accepted_at=now(),accepted_method=p_data->>'method' WHERE id=q.id;
  UPDATE public.cases SET quote_reference=q.number,quote_validated_at=coalesce(quote_validated_at,now()),quote_method=p_data->>'method',quote_validated_by=auth.uid() WHERE id=q.case_id;
  INSERT INTO public.notifications(case_id,title) VALUES(q.case_id,'Devis '||q.number||' accepté · démarrage des travaux autorisé');
  INSERT INTO public.events(case_id,actor_id,title) VALUES(q.case_id,auth.uid(),'Devis '||q.number||' accepté · '||(p_data->>'method'));
 ELSIF p_action='refuse' THEN
  IF q.status<>'Brouillon' THEN RAISE EXCEPTION 'Ce devis n''est plus en brouillon'; END IF;
  UPDATE public.quotes SET status='Refusé' WHERE id=q.id;
  INSERT INTO public.events(case_id,actor_id,title) VALUES(q.case_id,auth.uid(),'Devis '||q.number||' refusé');
 ELSIF p_action='send' THEN
  IF q.status NOT IN ('Accepté','Facturé') THEN RAISE EXCEPTION 'Le devis doit être accepté avant l''envoi'; END IF;
  UPDATE public.quotes SET sent_at=now() WHERE id=q.id;
  INSERT INTO public.events(case_id,actor_id,title) VALUES(q.case_id,auth.uid(),'Devis '||q.number||' envoyé au client · mode test');
 ELSIF p_action='invoice' THEN
  IF q.status<>'Accepté' THEN RAISE EXCEPTION 'Seul un devis accepté peut être facturé'; END IF;
  INSERT INTO public.invoices(quote_id,case_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,issued_by)
  VALUES(q.id,q.case_id,q.customer_name,q.customer_email,q.customer_address,q.vehicle,q.lines,q.vat_rate,auth.uid()) RETURNING id INTO result;
  UPDATE public.quotes SET status='Facturé' WHERE id=q.id;
  INSERT INTO public.events(case_id,actor_id,title) SELECT q.case_id,auth.uid(),'Facture '||number||' émise depuis le devis '||q.number FROM public.invoices WHERE id=result;
  RETURN result;
 ELSE RAISE EXCEPTION 'Action inconnue'; END IF;
 RETURN q.id;
END $$;
REVOKE EXECUTE ON FUNCTION public.quote_action(text,uuid,jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.quote_action(text,uuid,jsonb) TO authenticated;