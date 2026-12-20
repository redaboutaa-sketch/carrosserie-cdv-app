-- Phase 4 : contrôle qualité obligatoire avant restitution et corrections du contrôle de sécurité approfondi.
ALTER TABLE public.cases
  ADD COLUMN quality_checked_at timestamptz,
  ADD COLUMN quality_checked_by uuid,
  ADD COLUMN quality_notes text NOT NULL DEFAULT '' CHECK (length(quality_notes) <= 2000);

CREATE OR REPLACE FUNCTION public.case_action(p_action text, p_id uuid DEFAULT NULL::uuid, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c public.cases; t public.tasks; result uuid; label text; n int;
BEGIN
IF auth.uid() IS NULL OR NOT public.is_staff() THEN RAISE EXCEPTION 'Accès réservé aux collaborateurs autorisés'; END IF;
IF p_action='create' THEN
 IF NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil'; END IF;
 INSERT INTO public.cases(plate,brand,model,mileage,entry_date,client_name,phone,reason,notes) VALUES(upper(trim(p_data->>'plate')),trim(p_data->>'brand'),trim(p_data->>'model'),coalesce((p_data->>'mileage')::int,0),coalesce((p_data->>'entry_date')::date,current_date),trim(p_data->>'client_name'),coalesce(p_data->>'phone',''),coalesce(p_data->>'reason',''),coalesce(p_data->>'notes','')) RETURNING id INTO result;
 label:='Véhicule enregistré à l’accueil';
ELSE
 IF p_action='task_status' THEN SELECT * INTO t FROM public.tasks WHERE id=p_id; p_id:=t.case_id; END IF;
 SELECT * INTO c FROM public.cases WHERE id=p_id FOR UPDATE;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
 result:=c.id;
 IF c.returned_at IS NOT NULL AND p_action<>'sms_retry' THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
 IF p_action<>'task_status' AND NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil'; END IF;
 CASE p_action
 WHEN 'quote' THEN
  IF length(trim(coalesce(p_data->>'reference','')))=0 OR p_data->>'method' NOT IN ('Signature','Téléphone','E-mail','En personne') THEN RAISE EXCEPTION 'Validation incomplète'; END IF;
  UPDATE public.cases SET quote_reference=p_data->>'reference',quote_validated_at=now(),quote_method=p_data->>'method',quote_validated_by=auth.uid() WHERE id=c.id;
  label:='Devis validé par le client · '||(p_data->>'method');
 WHEN 'task_add' THEN
  IF c.quote_validated_at IS NULL THEN RAISE EXCEPTION 'Validez le devis avant les interventions'; END IF;
  INSERT INTO public.tasks(case_id,title,description,category,assignee_id) VALUES(c.id,p_data->>'title',coalesce(p_data->>'description',''),p_data->>'category',nullif(p_data->>'assignee_id','')::uuid);
  INSERT INTO public.notifications(case_id,recipient_id,title) VALUES(c.id,nullif(p_data->>'assignee_id','')::uuid,'Nouvelle intervention assignée · '||(p_data->>'title'));
  label:='Intervention ajoutée · '||(p_data->>'title');
  UPDATE public.cases SET quality_checked_at=NULL,quality_checked_by=NULL WHERE id=c.id AND quality_checked_at IS NOT NULL;
 WHEN 'task_status' THEN
  IF NOT public.is_office() AND (t.assignee_id IS DISTINCT FROM auth.uid() OR NOT public.has_role(auth.uid(),'technicien')) THEN RAISE EXCEPTION 'Intervention non assignée'; END IF;
  IF c.quote_validated_at IS NULL THEN RAISE EXCEPTION 'Devis non validé'; END IF;
  UPDATE public.tasks SET status=p_data->>'status',part=coalesce(p_data->>'part',''),delivery_date=nullif(p_data->>'delivery_date','')::date,notes=coalesce(p_data->>'notes','') WHERE id=t.id;
  label:=t.title||' · '||(p_data->>'status');
  IF p_data->>'status'<>'Terminée' THEN UPDATE public.cases SET quality_checked_at=NULL,quality_checked_by=NULL WHERE id=c.id AND quality_checked_at IS NOT NULL; END IF;
  IF p_data->>'status' IN ('En attente de pièces','Terminée') AND t.status IS DISTINCT FROM p_data->>'status' THEN INSERT INTO public.notifications(case_id,title) VALUES(c.id,label); END IF;
 WHEN 'return' THEN
  IF c.quote_validated_at IS NULL OR NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id) OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>'Terminée') THEN RAISE EXCEPTION 'Toutes les interventions doivent être terminées'; END IF;
  IF c.quality_checked_at IS NULL THEN RAISE EXCEPTION 'Le contrôle qualité doit être validé par le responsable avant la restitution'; END IF;
  UPDATE public.cases SET returned_at=now() WHERE id=c.id; label:='Véhicule restitué au client';
 WHEN 'quality' THEN
  IF NOT public.has_role(auth.uid(),'responsable') THEN RAISE EXCEPTION 'Le contrôle qualité est réservé au responsable'; END IF;
  IF c.quote_validated_at IS NULL OR NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id) OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>'Terminée') THEN RAISE EXCEPTION 'Toutes les interventions doivent être terminées'; END IF;
  IF c.quality_checked_at IS NOT NULL THEN RAISE EXCEPTION 'Le contrôle qualité est déjà validé'; END IF;
  UPDATE public.cases SET quality_checked_at=now(),quality_checked_by=auth.uid(),quality_notes=left(coalesce(p_data->>'notes',''),2000) WHERE id=c.id;
  INSERT INTO public.notifications(case_id,title) VALUES(c.id,'Contrôle qualité validé · restitution possible · '||c.plate);
  label:='Contrôle qualité validé par le responsable';
 WHEN 'sms_retry' THEN
  IF NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id) OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>'Terminée') THEN RAISE EXCEPTION 'Véhicule non prêt'; END IF;
  INSERT INTO public.sms_logs(case_id,body,status,automatic) VALUES(c.id,'Bonjour '||split_part(c.client_name,' ',1)||', votre '||c.brand||' '||c.model||' est prêt à être récupéré à la Carrosserie de Vendeville, 21 rue de Faches, 59175 Vendeville. À bientôt !',CASE WHEN c.phone='' THEN 'Numéro manquant' ELSE 'Test enregistré' END,false);
  label:='Relance SMS manuelle · mode test';
 ELSE RAISE EXCEPTION 'Action inconnue'; END CASE;
END IF;
INSERT INTO public.events(case_id,actor_id,title) VALUES(result,auth.uid(),label);
IF p_action='task_status' AND NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=result AND status<>'Terminée') THEN
 INSERT INTO public.sms_logs(case_id,body,status) VALUES(result,'Bonjour '||split_part(c.client_name,' ',1)||', votre '||c.brand||' '||c.model||' est prêt à être récupéré à la Carrosserie de Vendeville, 21 rue de Faches, 59175 Vendeville. À bientôt !',CASE WHEN c.phone='' THEN 'Numéro manquant' ELSE 'Test enregistré' END) ON CONFLICT(case_id) WHERE automatic DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n>0 THEN INSERT INTO public.notifications(case_id,title) VALUES(result,'Véhicule prêt à restituer · '||c.plate); END IF;
END IF;
RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.part_request_action(p_id uuid, p_action text, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r public.part_requests; t public.tasks; reserved numeric; available numeric; op text;
BEGIN
  SELECT * INTO r FROM public.part_requests WHERE id=p_id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Demande introuvable'; END IF;
  SELECT * INTO t FROM public.tasks WHERE id=r.task_id;
  IF auth.uid() IS NULL OR NOT public.is_staff() THEN RAISE EXCEPTION 'Accès réservé à l’équipe'; END IF;
  IF NOT public.is_office() AND (t.assignee_id IS DISTINCT FROM auth.uid() OR r.requested_by IS DISTINCT FROM auth.uid()) THEN RAISE EXCEPTION 'Demande non autorisée'; END IF;
  IF p_action IN ('validate','refuse','reserve') AND NOT public.is_office() THEN RAISE EXCEPTION 'Validation réservée à l’accueil et au responsable'; END IF;
  IF p_action='validate' THEN
    IF r.status<>'En validation' THEN RAISE EXCEPTION 'Cette demande ne peut plus être validée'; END IF;
    UPDATE public.part_requests SET status='Validée',validated_by=auth.uid(),updated_at=now() WHERE id=r.id;
  ELSIF p_action='refuse' THEN
    IF r.status<>'En validation' THEN RAISE EXCEPTION 'Cette demande ne peut plus être refusée'; END IF;
    UPDATE public.part_requests SET status='Refusée',validated_by=auth.uid(),updated_at=now() WHERE id=r.id;
  ELSIF p_action='cancel' THEN
    IF r.status IN ('Utilisée','Annulée','Commandée','Reçue','Partiellement reçue') THEN RAISE EXCEPTION 'Cette demande ne peut plus être annulée'; END IF;
    SELECT coalesce(-SUM(quantity),0) INTO reserved FROM public.stock_movements WHERE request_id=r.id AND kind IN ('reservation','release');
    IF reserved>0 THEN INSERT INTO public.stock_movements(part_id,request_id,case_id,kind,quantity,note,operation_key,actor_id) VALUES(r.part_id,r.id,t.case_id,'release',reserved,'Annulation de la réservation','cancel-release:'||r.id,auth.uid()); END IF;
    UPDATE public.part_requests SET status='Annulée',updated_at=now() WHERE id=r.id;
  ELSIF p_action='reserve' THEN
    IF r.status<>'Validée' OR r.part_id IS NULL THEN RAISE EXCEPTION 'Choisissez une pièce du catalogue avant la réservation'; END IF;
    SELECT coalesce(on_hand,0)-coalesce(reserved,0) INTO available FROM public.part_stock WHERE part_id=r.part_id;
    IF available<r.quantity THEN RAISE EXCEPTION 'Stock disponible insuffisant (% disponible)',available; END IF;
    INSERT INTO public.stock_movements(part_id,request_id,case_id,kind,quantity,note,operation_key,actor_id) VALUES(r.part_id,r.id,t.case_id,'reservation',-r.quantity,'Réservation pour intervention','reserve:'||r.id,auth.uid());
    UPDATE public.part_requests SET status='Réservée',updated_at=now() WHERE id=r.id;
  ELSIF p_action='consume' THEN
    IF r.status NOT IN ('Réservée','Reçue') THEN RAISE EXCEPTION 'La pièce doit être réservée ou reçue'; END IF;
    op:=left(coalesce(p_data->>'operation_key',gen_random_uuid()::text),120);
    IF EXISTS(SELECT 1 FROM public.stock_movements WHERE operation_key=op||':consumption') THEN RETURN r.id; END IF;
    SELECT coalesce(-SUM(quantity),0) INTO reserved FROM public.stock_movements WHERE request_id=r.id AND kind IN ('reservation','release');
    IF reserved<r.quantity THEN RAISE EXCEPTION 'Réservation insuffisante pour cette consommation'; END IF;
    INSERT INTO public.stock_movements(part_id,request_id,case_id,kind,quantity,note,operation_key,actor_id) VALUES(r.part_id,r.id,t.case_id,'release',r.quantity,'Consommation de la pièce réservée',op||':release',auth.uid()),(r.part_id,r.id,t.case_id,'consumption',-r.quantity,'Pièce consommée sur le dossier',op||':consumption',auth.uid());
    UPDATE public.part_requests SET status='Utilisée',updated_at=now() WHERE id=r.id;
    INSERT INTO public.events(case_id,actor_id,title) VALUES(t.case_id,auth.uid(),'Pièce consommée · '||r.designation);
  ELSE RAISE EXCEPTION 'Action de demande inconnue'; END IF;
  INSERT INTO public.notifications(case_id,recipient_id,title) VALUES(t.case_id,r.requested_by,'Demande de pièce · '||(SELECT status FROM public.part_requests WHERE id=r.id)||' · '||r.designation);
  RETURN r.id;
END $function$;

-- Un rôle ne se vérifie que pour soi-même, sauf par le responsable.
CREATE OR REPLACE FUNCTION public.has_role(u uuid, r app_role) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT (auth.uid() IS NULL OR u = auth.uid()
          OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'responsable'))
     AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = u AND role = r)
$$;

-- Une personne dont le rôle a été retiré ne lit plus ses anciennes demandes de pièces.
DROP POLICY part_requests_read ON public.part_requests;
CREATE POLICY part_requests_read ON public.part_requests FOR SELECT TO authenticated USING (
  (SELECT public.is_office()) OR ((SELECT public.is_staff()) AND (
    requested_by = (SELECT auth.uid())
    OR EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = part_requests.task_id AND t.assignee_id = (SELECT auth.uid()))))
);
