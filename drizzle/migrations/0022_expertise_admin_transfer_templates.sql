
-- 1. Modèle de document (vide = choix automatique selon les lignes)
ALTER TABLE public.quotes ADD COLUMN template text NOT NULL DEFAULT '';
ALTER TABLE public.invoice_drafts ADD COLUMN template text NOT NULL DEFAULT '';
ALTER TABLE public.invoices ADD COLUMN template text NOT NULL DEFAULT '';

-- 2. Rapports d'expertise
CREATE TABLE public.expertise_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('Initial','Complémentaire')),
  file_path text NOT NULL DEFAULT '',
  file_name text NOT NULL DEFAULT '',
  data jsonb NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX expertise_reports_case_idx ON public.expertise_reports (case_id, created_at);
GRANT SELECT ON public.expertise_reports TO authenticated;
GRANT ALL ON public.expertise_reports TO service_role;
ALTER TABLE public.expertise_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY expertise_reports_office_read ON public.expertise_reports FOR SELECT TO authenticated USING ((SELECT public.is_office()));

CREATE FUNCTION public.save_expertise_report(p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE c public.cases; result uuid; v_kind text; v_path text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'L''import d''une expertise est réservé à l''administrateur'; END IF;
  SELECT * INTO c FROM public.cases WHERE id=(p_data->>'case_id')::uuid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF jsonb_typeof(p_data->'data')<>'object' OR jsonb_typeof(p_data->'data'->'lines')<>'array' THEN RAISE EXCEPTION 'Rapport d''expertise invalide'; END IF;
  IF jsonb_array_length(p_data->'data'->'lines')>400 OR pg_column_size(p_data->'data')>400000 THEN RAISE EXCEPTION 'Rapport d''expertise trop volumineux'; END IF;
  v_path := left(coalesce(p_data->>'file_path',''),500);
  IF v_path<>'' AND v_path NOT LIKE c.id::text||'/expertises/%' THEN RAISE EXCEPTION 'Emplacement du fichier invalide'; END IF;
  v_kind := CASE WHEN EXISTS(SELECT 1 FROM public.expertise_reports r WHERE r.case_id=c.id) THEN 'Complémentaire' ELSE 'Initial' END;
  INSERT INTO public.expertise_reports(case_id,kind,file_path,file_name,data,created_by)
  VALUES(c.id,v_kind,v_path,left(coalesce(p_data->>'file_name',''),200),p_data->'data',auth.uid()) RETURNING id INTO result;
  INSERT INTO public.events(case_id,actor_id,title) VALUES(c.id,auth.uid(),CASE v_kind WHEN 'Initial' THEN 'Rapport d''expertise importé' ELSE 'Rapport d''expertise complémentaire importé' END);
  RETURN result;
END $fn$;
REVOKE EXECUTE ON FUNCTION public.save_expertise_report(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_expertise_report(jsonb) TO authenticated, service_role;

-- 3. Administrateur principal et traçabilité des rôles
CREATE TABLE public.admin_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  primary_admin_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.admin_settings TO authenticated;
GRANT ALL ON public.admin_settings TO service_role;
ALTER TABLE public.admin_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY admin_settings_staff_read ON public.admin_settings FOR SELECT TO authenticated USING ((SELECT public.is_staff()));
INSERT INTO public.admin_settings(id, primary_admin_id)
VALUES (1, (SELECT u.id FROM auth.users u JOIN public.user_roles r ON r.user_id=u.id AND r.role='responsable' WHERE lower(u.email)='contact.carrosserie.cdv@gmail.com' LIMIT 1));

CREATE TABLE public.role_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  actor_id uuid,
  old_role text NOT NULL DEFAULT '',
  new_role text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX role_changes_created_idx ON public.role_changes (created_at DESC);
GRANT SELECT ON public.role_changes TO authenticated;
GRANT ALL ON public.role_changes TO service_role;
ALTER TABLE public.role_changes ENABLE ROW LEVEL SECURITY;
CREATE POLICY role_changes_admin_read ON public.role_changes FOR SELECT TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'responsable')));

CREATE OR REPLACE FUNCTION public.set_staff_role(p_user uuid, p_role app_role) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE v_primary uuid; v_old text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'responsable') THEN RAISE EXCEPTION 'Réservé au responsable'; END IF;
  IF p_user=auth.uid() THEN RAISE EXCEPTION 'Vous ne pouvez pas modifier votre propre rôle'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_user) THEN RAISE EXCEPTION 'Collaborateur introuvable'; END IF;
  SELECT primary_admin_id INTO v_primary FROM public.admin_settings WHERE id=1 FOR UPDATE;
  SELECT role::text INTO v_old FROM public.user_roles WHERE user_id=p_user LIMIT 1;
  IF p_user=v_primary THEN RAISE EXCEPTION 'Le rôle de l''administrateur principal ne change que s''il transmet lui-même l''administration'; END IF;
  IF v_primary IS NOT NULL AND auth.uid()<>v_primary AND (p_role='responsable' OR coalesce(v_old,'')='responsable') THEN
    RAISE EXCEPTION 'Seul l''administrateur principal peut donner ou retirer le rôle Responsable';
  END IF;
  DELETE FROM public.user_roles WHERE user_id=p_user;
  INSERT INTO public.user_roles(user_id,role) VALUES(p_user,p_role);
  INSERT INTO public.role_changes(user_id,actor_id,old_role,new_role) VALUES(p_user,auth.uid(),coalesce(v_old,''),p_role::text);
END $fn$;

CREATE FUNCTION public.transfer_admin(p_user uuid, p_keep boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE v_primary uuid; v_old text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'responsable') THEN RAISE EXCEPTION 'Réservé à l''administrateur'; END IF;
  SELECT primary_admin_id INTO v_primary FROM public.admin_settings WHERE id=1 FOR UPDATE;
  IF v_primary IS NOT NULL AND v_primary<>auth.uid() THEN RAISE EXCEPTION 'Seul l''administrateur principal peut transmettre l''administration'; END IF;
  IF p_user IS NULL OR p_user=auth.uid() THEN RAISE EXCEPTION 'Choisissez un autre collaborateur'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_user) THEN RAISE EXCEPTION 'Collaborateur introuvable'; END IF;
  IF NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p_user AND u.email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Ce collaborateur doit d''abord confirmer son adresse e-mail';
  END IF;
  SELECT role::text INTO v_old FROM public.user_roles WHERE user_id=p_user LIMIT 1;
  -- Le nouvel administrateur reçoit ses droits avant tout retrait : l''atelier n''est jamais sans administrateur.
  DELETE FROM public.user_roles WHERE user_id=p_user;
  INSERT INTO public.user_roles(user_id,role) VALUES(p_user,'responsable');
  UPDATE public.admin_settings SET primary_admin_id=p_user, updated_at=now() WHERE id=1;
  INSERT INTO public.role_changes(user_id,actor_id,old_role,new_role,note) VALUES(p_user,auth.uid(),coalesce(v_old,''),'responsable','Administrateur principal');
  IF NOT coalesce(p_keep,true) THEN
    DELETE FROM public.user_roles WHERE user_id=auth.uid();
    INSERT INTO public.user_roles(user_id,role) VALUES(auth.uid(),'accueil');
    INSERT INTO public.role_changes(user_id,actor_id,old_role,new_role,note) VALUES(auth.uid(),auth.uid(),'responsable','accueil','Administration transmise');
  ELSE
    INSERT INTO public.role_changes(user_id,actor_id,old_role,new_role,note) VALUES(auth.uid(),auth.uid(),'responsable','responsable','Administration transmise · accès conservé');
  END IF;
END $fn$;
REVOKE EXECUTE ON FUNCTION public.transfer_admin(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.transfer_admin(uuid, boolean) TO authenticated, service_role;

-- 4. Devis et factures : enregistrement du modèle de document
CREATE OR REPLACE FUNCTION public.quote_action(p_action text, p_id uuid, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE q public.quotes; c public.cases; result uuid; missing text[]; ins jsonb; v_ded numeric; v_cov numeric; v_tpl text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'Les devis et factures sont réservés à l''administrateur'; END IF;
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
    v_tpl := coalesce(p_data->>'template','');
    IF v_tpl NOT IN ('','mecanique','carrosserie','pare-brise') THEN RAISE EXCEPTION 'Modèle de document invalide'; END IF;
    IF p_id IS NULL THEN
      SELECT * INTO c FROM public.cases WHERE id=(p_data->>'case_id')::uuid;
      IF NOT FOUND THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
      INSERT INTO public.quotes(case_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,created_by,insurance,template)
      VALUES(c.id,p_data->>'customer_name',coalesce(p_data->>'customer_email',''),coalesce(p_data->>'customer_address',''),c.brand||' '||c.model||' · '||c.plate,p_data->'lines',coalesce((p_data->>'vat_rate')::numeric,20),auth.uid(),ins,v_tpl) RETURNING id INTO result;
      INSERT INTO public.events(case_id,actor_id,title) SELECT c.id,auth.uid(),'Devis créé · '||number FROM public.quotes WHERE id=result;
      RETURN result;
    END IF;
    SELECT * INTO q FROM public.quotes WHERE id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Devis introuvable'; END IF;
    IF q.status<>'Brouillon' THEN RAISE EXCEPTION 'Seul un devis en brouillon est modifiable'; END IF;
    UPDATE public.quotes SET customer_name=p_data->>'customer_name',customer_email=coalesce(p_data->>'customer_email',''),customer_address=coalesce(p_data->>'customer_address',''),lines=p_data->'lines',vat_rate=coalesce((p_data->>'vat_rate')::numeric,20),insurance=ins,template=CASE WHEN p_data ? 'template' THEN v_tpl ELSE template END WHERE id=q.id;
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
    INSERT INTO public.invoices(quote_id,case_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,issued_by,issuer,insurance,template)
    SELECT q.id,q.case_id,q.customer_name,q.customer_email,q.customer_address,q.vehicle,q.lines,q.vat_rate,auth.uid(),to_jsonb(cs),q.insurance,q.template
    FROM public.company_settings cs WHERE cs.id=1 RETURNING id INTO result;
    UPDATE public.quotes SET status='Facturé' WHERE id=q.id;
    INSERT INTO public.events(case_id,actor_id,title) SELECT q.case_id,auth.uid(),'Facture '||number||' émise depuis le devis '||q.number FROM public.invoices WHERE id=result;
    RETURN result;
  ELSE RAISE EXCEPTION 'Action inconnue'; END IF;
  RETURN q.id;
END $function$;

CREATE OR REPLACE FUNCTION public.invoice_draft_action(p_action text, p_id uuid, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE d public.invoice_drafts; q public.quotes; c public.cases; result uuid; missing text[]; ins jsonb; v_ded numeric; v_cov numeric; v_tpl text; v_number text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'Les devis et factures sont réservés à l''administrateur'; END IF;

  IF p_action = 'from_quote' THEN
    SELECT * INTO q FROM public.quotes WHERE id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Devis introuvable'; END IF;
    IF EXISTS(SELECT 1 FROM public.invoices i WHERE i.quote_id=q.id) THEN RAISE EXCEPTION 'Ce devis est déjà facturé'; END IF;
    SELECT id INTO result FROM public.invoice_drafts WHERE quote_id=q.id;
    IF result IS NOT NULL THEN RETURN result; END IF;
    IF q.status<>'Accepté' THEN RAISE EXCEPTION 'Seul un devis accepté peut être converti en facture'; END IF;
    INSERT INTO public.invoice_drafts(case_id,quote_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,insurance,created_by,updated_by,template)
    VALUES(q.case_id,q.id,q.customer_name,q.customer_email,q.customer_address,q.vehicle,q.lines,q.vat_rate,q.insurance,auth.uid(),auth.uid(),q.template) RETURNING id INTO result;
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
    v_tpl := coalesce(p_data->>'template','');
    IF v_tpl NOT IN ('','mecanique','carrosserie','pare-brise') THEN RAISE EXCEPTION 'Modèle de document invalide'; END IF;
    IF p_id IS NULL THEN
      SELECT * INTO c FROM public.cases WHERE id=(p_data->>'case_id')::uuid;
      IF NOT FOUND THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
      INSERT INTO public.invoice_drafts(case_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,insurance,created_by,updated_by,template)
      VALUES(c.id,p_data->>'customer_name',coalesce(p_data->>'customer_email',''),coalesce(p_data->>'customer_address',''),c.brand||' '||c.model||' · '||c.plate,p_data->'lines',coalesce((p_data->>'vat_rate')::numeric,20),ins,auth.uid(),auth.uid(),v_tpl) RETURNING id INTO result;
      INSERT INTO public.events(case_id,actor_id,title) VALUES(c.id,auth.uid(),'Facture brouillon créée sans devis');
      RETURN result;
    END IF;
    SELECT * INTO d FROM public.invoice_drafts WHERE id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Brouillon de facture introuvable'; END IF;
    UPDATE public.invoice_drafts SET customer_name=p_data->>'customer_name',customer_email=coalesce(p_data->>'customer_email',''),customer_address=coalesce(p_data->>'customer_address',''),lines=p_data->'lines',vat_rate=coalesce((p_data->>'vat_rate')::numeric,20),insurance=ins,template=CASE WHEN p_data ? 'template' THEN v_tpl ELSE template END,updated_by=auth.uid(),updated_at=now() WHERE id=d.id;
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
    INSERT INTO public.invoices(quote_id,case_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,issued_by,issuer,insurance,template)
    SELECT d.quote_id,d.case_id,d.customer_name,d.customer_email,d.customer_address,d.vehicle,d.lines,d.vat_rate,auth.uid(),to_jsonb(cs),d.insurance,d.template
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
