ALTER TABLE public.cases DROP CONSTRAINT cases_ready_email_status_check;
ALTER TABLE public.cases ADD CONSTRAINT cases_ready_email_status_check
  CHECK (ready_email_status IN ('', 'Adresse manquante', 'En cours', 'Envoyé', 'Échec', 'Résultat à vérifier'));

CREATE OR REPLACE FUNCTION public.claim_ready_email(p_case uuid, p_manual boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.cases; recipient text; attempt uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_staff() OR NOT public.can_read_case(p_case) THEN
    RAISE EXCEPTION 'Accès réservé aux collaborateurs autorisés sur ce dossier';
  END IF;
  IF p_manual AND NOT public.is_office() THEN
    RAISE EXCEPTION 'Relance réservée à l''accueil et au responsable';
  END IF;
  SELECT * INTO c FROM public.cases WHERE id=p_case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF c.returned_at IS NOT NULL AND NOT p_manual THEN
    RETURN jsonb_build_object('status','ignored');
  END IF;
  IF c.quote_validated_at IS NULL OR NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id)
     OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>'Terminée') THEN
    RETURN jsonb_build_object('status','not_ready');
  END IF;
  IF c.ready_email_status='Envoyé' THEN
    RETURN jsonb_build_object('status','already_sent','recipient',c.ready_email_recipient);
  END IF;
  IF c.ready_email_status='En cours' AND c.ready_email_attempted_at > now()-interval '10 minutes' THEN
    RETURN jsonb_build_object('status','in_progress');
  END IF;
  IF c.ready_email_status='En cours' THEN
    UPDATE public.cases SET ready_email_status='Résultat à vérifier',ready_email_error='Le résultat Brevo précédent doit être vérifié avant toute relance.' WHERE id=c.id;
  END IF;
  IF c.ready_email_status='Résultat à vérifier' OR c.ready_email_status='En cours' THEN
    RETURN jsonb_build_object('status','uncertain','attempt_id',c.ready_email_attempt_id,'recipient',c.ready_email_recipient,'provider_id',c.ready_email_provider_id,'attempted_at',c.ready_email_attempted_at,'client_name',c.client_name,'plate',c.plate,'brand',c.brand,'model',c.model,'returned_at',c.returned_at);
  END IF;

  SELECT lower(trim(cu.email)) INTO recipient FROM public.vehicles v JOIN public.customers cu ON cu.id=v.customer_id WHERE v.id=c.vehicle_id;
  recipient:=coalesce(recipient,'');
  IF recipient='' OR recipient !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    UPDATE public.cases SET ready_email_status='Adresse manquante',ready_email_recipient='',ready_email_error='Rattachez le dossier à un véhicule dont la fiche client contient une adresse e-mail valide.' WHERE id=c.id;
    RETURN jsonb_build_object('status','missing_recipient');
  END IF;
  attempt:=gen_random_uuid();
  UPDATE public.cases SET ready_email_status='En cours',ready_email_recipient=recipient,ready_email_attempted_at=now(),ready_email_attempt_id=attempt,ready_email_error='' WHERE id=c.id;
  RETURN jsonb_build_object('status','send','attempt_id',attempt,'case_id',c.id,'recipient',recipient,'client_name',c.client_name,'plate',c.plate,'brand',c.brand,'model',c.model,'returned_at',c.returned_at);
END $$;
REVOKE EXECUTE ON FUNCTION public.claim_ready_email(uuid,boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.claim_ready_email(uuid,boolean) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.claim_ready_email(uuid) FROM authenticated;
COMMENT ON FUNCTION public.claim_ready_email(uuid) IS 'DEPRECATED: replaced by claim_ready_email(uuid,boolean)';

CREATE OR REPLACE FUNCTION public.finish_ready_email(
  p_case uuid,p_attempt uuid,p_status text,p_provider_id text DEFAULT '',p_error text DEFAULT ''
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE changed integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_staff() OR NOT public.can_read_case(p_case) THEN
    RAISE EXCEPTION 'Accès réservé aux collaborateurs autorisés sur ce dossier';
  END IF;
  IF p_status NOT IN ('Envoyé','Échec','Résultat à vérifier') THEN RAISE EXCEPTION 'Résultat de notification invalide'; END IF;
  UPDATE public.cases SET
    ready_email_status=p_status,
    ready_email_sent_at=CASE WHEN p_status='Envoyé' THEN now() ELSE ready_email_sent_at END,
    ready_email_provider_id=CASE WHEN p_status='Envoyé' THEN left(coalesce(p_provider_id,''),200) ELSE ready_email_provider_id END,
    ready_email_error=CASE WHEN p_status='Envoyé' THEN '' ELSE left(coalesce(p_error,''),500) END
  WHERE id=p_case AND ((ready_email_status='En cours' AND ready_email_attempt_id=p_attempt) OR (ready_email_status='Résultat à vérifier' AND ready_email_attempt_id=p_attempt));
  GET DIAGNOSTICS changed=ROW_COUNT;
  IF changed>0 THEN
    INSERT INTO public.events(case_id,actor_id,title) VALUES(p_case,auth.uid(),
      CASE p_status WHEN 'Envoyé' THEN 'E-mail de fin de travaux accepté par Brevo'
      WHEN 'Échec' THEN 'Échec de l’e-mail de fin de travaux'
      ELSE 'Résultat Brevo de fin de travaux à vérifier' END);
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.finish_ready_email(uuid,uuid,text,text,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.finish_ready_email(uuid,uuid,text,text,text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ready_email_preview(p_case uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.cases; recipient text;
BEGIN
  IF NOT public.is_office() OR NOT public.can_read_case(p_case) THEN RAISE EXCEPTION 'Accès réservé à l''accueil et au responsable'; END IF;
  SELECT * INTO c FROM public.cases WHERE id=p_case;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF c.quote_validated_at IS NULL OR NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id) OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>'Terminée') THEN RAISE EXCEPTION 'Véhicule non prêt'; END IF;
  SELECT lower(trim(cu.email)) INTO recipient FROM public.vehicles v JOIN public.customers cu ON cu.id=v.customer_id WHERE v.id=c.vehicle_id;
  RETURN jsonb_build_object('case_id',c.id,'recipient',coalesce(recipient,''),'client_name',c.client_name,'plate',c.plate,'brand',c.brand,'model',c.model,'returned_at',c.returned_at,'status',c.ready_email_status);
END $$;
REVOKE EXECUTE ON FUNCTION public.ready_email_preview(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.ready_email_preview(uuid) TO authenticated;
