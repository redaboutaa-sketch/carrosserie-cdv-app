-- Signature électronique des devis (Documenso). Ajouts uniquement : aucune donnée existante n'est modifiée.
-- S'applique avec la migration 0036, qui ajoute l'étape « Finalisé » et le PDF figé.
-- La base reste seule juge de l'accord : un devis n'est accepté qu'avec le PDF signé archivé, pour sa version exacte.

-- 1. Demandes de signature et journal.
CREATE TABLE public.signature_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id uuid NOT NULL REFERENCES public.quotes(id),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  -- Photographie de ce qui est envoyé au client.
  quote_number text NOT NULL,
  quote_version integer NOT NULL,
  signer_name text NOT NULL CHECK (length(signer_name) BETWEEN 1 AND 200),
  signer_email text NOT NULL CHECK (length(signer_email) BETWEEN 3 AND 254),
  amount numeric NOT NULL,
  -- preparation : envoi en cours · signe : signé chez Documenso, archivage ou contrôle en attente · a_verifier : signé mais ne vaut pas accord
  -- annulation : à révoquer chez Documenso · annule : révoquée.
  status text NOT NULL DEFAULT 'preparation' CHECK (status IN ('preparation','envoye','consulte','signe','accepte','a_verifier','refuse','expire','annulation','annule','erreur')),
  error text NOT NULL DEFAULT '' CHECK (length(error) <= 500),
  envelope_id text UNIQUE,
  envelope_item_id text,
  recipient_id bigint,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  opened_at timestamptz,
  signed_at timestamptz,
  accepted_at timestamptz,
  expires_at timestamptz,
  reminded_at timestamptz,
  copy_sent_at timestamptz,
  synced_at timestamptz,
  refusal_reason text NOT NULL DEFAULT '' CHECK (length(refusal_reason) <= 1000),
  original_path text, original_sha256 text CHECK (original_sha256 ~ '^[0-9a-f]{64}$'),
  signed_path text, signed_sha256 text CHECK (signed_sha256 ~ '^[0-9a-f]{64}$'),
  certificate_path text, certificate_sha256 text CHECK (certificate_sha256 ~ '^[0-9a-f]{64}$'),
  -- Code à usage unique validé par le signataire, relevé dans le journal de Documenso.
  verified_at timestamptz,
  audit_path text, audit_sha256 text CHECK (audit_sha256 ~ '^[0-9a-f]{64}$'),
  CHECK (status <> 'accepte' OR (signed_at IS NOT NULL AND accepted_at IS NOT NULL AND signed_path IS NOT NULL AND signed_sha256 IS NOT NULL AND audit_path IS NOT NULL AND certificate_path IS NOT NULL AND verified_at IS NOT NULL))
);
-- Une seule demande vivante par devis : c'est la protection contre les doubles envois.
CREATE UNIQUE INDEX signature_requests_active_idx ON public.signature_requests(quote_id) WHERE status IN ('preparation','envoye','consulte','signe');
CREATE INDEX signature_requests_quote_idx ON public.signature_requests(quote_id, created_at DESC);
CREATE INDEX signature_requests_case_idx ON public.signature_requests(case_id);

CREATE TABLE public.signature_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id uuid REFERENCES public.signature_requests(id),
  source text NOT NULL CHECK (source IN ('application','webhook','controle')),
  title text NOT NULL CHECK (length(title) <= 500),
  actor_id uuid,
  -- Empreinte de l'événement reçu : un rejeu est ignoré.
  dedupe_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX signature_events_request_idx ON public.signature_events(request_id, id);

ALTER TABLE public.signature_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.signature_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.signature_requests, public.signature_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.signature_requests, public.signature_events TO authenticated, service_role;
CREATE POLICY signature_requests_read ON public.signature_requests FOR SELECT TO authenticated USING ((SELECT public.is_office()));
CREATE POLICY signature_events_read ON public.signature_events FOR SELECT TO authenticated USING ((SELECT public.is_office()));

-- 2. Garde-fous.
CREATE FUNCTION public.guard_signature_request() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Une demande de signature ne se supprime pas'; END IF;
  IF (NEW.quote_id, NEW.case_id, NEW.quote_number, NEW.quote_version, NEW.signer_name, NEW.signer_email, NEW.amount, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM (OLD.quote_id, OLD.case_id, OLD.quote_number, OLD.quote_version, OLD.signer_name, OLD.signer_email, OLD.amount, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'Une demande de signature ne change pas de contenu'; END IF;
  IF OLD.envelope_id IS NOT NULL AND NEW.envelope_id IS DISTINCT FROM OLD.envelope_id OR OLD.original_sha256 IS NOT NULL AND (NEW.original_path, NEW.original_sha256) IS DISTINCT FROM (OLD.original_path, OLD.original_sha256)
     OR OLD.signed_sha256 IS NOT NULL AND (NEW.signed_path, NEW.signed_sha256) IS DISTINCT FROM (OLD.signed_path, OLD.signed_sha256) THEN
    RAISE EXCEPTION 'Les pièces d’une demande de signature ne se remplacent pas'; END IF;
  IF OLD.status = 'accepte' AND NEW.status <> 'accepte' THEN RAISE EXCEPTION 'Un accord signé ne se modifie pas'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_signature_request BEFORE UPDATE OR DELETE ON public.signature_requests FOR EACH ROW EXECUTE FUNCTION public.guard_signature_request();

/* Contenu figé dès la préparation ; un devis clos ou accepté autrement révoque la demande en cours. */
CREATE FUNCTION public.guard_signed_quote() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (NEW.lines, NEW.vat_rate, NEW.customer_name, NEW.customer_email, NEW.customer_address, NEW.vehicle, NEW.insurance, NEW.template)
     IS DISTINCT FROM (OLD.lines, OLD.vat_rate, OLD.customer_name, OLD.customer_email, OLD.customer_address, OLD.vehicle, OLD.insurance, OLD.template)
     AND EXISTS(SELECT 1 FROM public.signature_requests WHERE quote_id = OLD.id AND status IN ('preparation','envoye','consulte','signe')) THEN
    RAISE EXCEPTION 'Une demande de signature est en cours sur ce devis : annulez-la ou préparez une nouvelle version'; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status NOT IN ('Brouillon', 'Envoyé') THEN
    WITH r AS (UPDATE public.signature_requests SET status = CASE WHEN envelope_id IS NULL THEN 'annule' ELSE 'annulation' END
      WHERE quote_id = OLD.id AND status IN ('preparation','envoye','consulte','signe') RETURNING id)
    INSERT INTO public.signature_events(request_id, source, title, actor_id) SELECT id, 'application', 'Demande à révoquer · devis « ' || NEW.status || ' »', auth.uid() FROM r;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_signed_quote AFTER UPDATE ON public.quotes FOR EACH ROW EXECUTE FUNCTION public.guard_signed_quote();

-- 3. Actions des collaborateurs (service administratif et administrateur).
/* Réserve l'envoi. `p_amount` et `p_email` sont ceux affichés dans la confirmation : s'ils ont changé, rien ne part. */
CREATE FUNCTION public.claim_signature(p_quote uuid, p_email text, p_amount numeric) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quotes; c public.cases; r public.signature_requests; v_case uuid; v_missing text[]; v_ttc numeric; v_days integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_billing() THEN RAISE EXCEPTION 'L’envoi en signature est réservé au service administratif et à l’administrateur'; END IF;
  SELECT case_id INTO v_case FROM public.quotes WHERE id = p_quote;
  SELECT * INTO c FROM public.cases WHERE id = v_case FOR UPDATE;
  SELECT * INTO q FROM public.quotes WHERE id = p_quote FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'Devis introuvable'; END IF;
  IF q.status = 'Brouillon' THEN RAISE EXCEPTION 'Finalisez le devis avant de l’envoyer pour signature'; END IF;
  IF q.status NOT IN ('Finalisé', 'Envoyé') THEN RAISE EXCEPTION 'Un devis « % » ne s’envoie pas en signature', q.status; END IF;
  IF q.external_reference <> '' THEN RAISE EXCEPTION 'Un devis fait dans un autre logiciel ne s’envoie pas en signature'; END IF;
  IF q.final_sha256 = '' THEN RAISE EXCEPTION 'Ce devis a été envoyé avant l’étape de finalisation : préparez une nouvelle version'; END IF;
  IF c.returned_at IS NOT NULL OR c.closed_at IS NOT NULL THEN RAISE EXCEPTION 'Ce dossier est clos'; END IF;
  v_missing := public.company_missing_fields();
  IF array_length(v_missing, 1) > 0 THEN RAISE EXCEPTION 'Informations de l’entreprise à compléter : %', array_to_string(v_missing, ', '); END IF;
  v_ttc := public.document_ttc(q.lines, q.vat_rate);
  IF jsonb_array_length(q.lines) = 0 OR v_ttc <= 0 OR btrim(q.customer_name) = '' THEN RAISE EXCEPTION 'Devis incomplet : client, lignes et montant sont obligatoires'; END IF;
  IF q.customer_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Adresse e-mail du client manquante ou invalide'; END IF;
  IF lower(btrim(p_email)) IS DISTINCT FROM lower(btrim(q.customer_email)) OR p_amount IS DISTINCT FROM v_ttc THEN RAISE EXCEPTION 'Le devis a changé depuis l’ouverture de cette fenêtre : vérifiez-le à nouveau'; END IF;
  -- Le lien expire au plus tard le dernier jour de validité du devis.
  v_days := public.quote_valid_until(q) - (now() AT TIME ZONE 'Europe/Paris')::date;
  IF v_days < 1 THEN RAISE EXCEPTION 'Ce devis arrive au bout de ses 30 jours de validité : préparez une nouvelle version'; END IF;
  IF q.send_status = 'En cours' AND q.send_attempted_at > now() - interval '10 minutes' THEN RAISE EXCEPTION 'Un envoi de ce devis par e-mail est en cours'; END IF;
  -- Envoi interrompu : l'ancienne demande est révoquée avant d'en ouvrir une autre.
  UPDATE public.signature_requests SET status = CASE WHEN envelope_id IS NULL THEN 'erreur' ELSE 'annulation' END, error = 'Envoi interrompu' WHERE quote_id = q.id AND status = 'preparation' AND created_at < now() - interval '10 minutes';
  IF EXISTS(SELECT 1 FROM public.signature_requests WHERE quote_id = q.id AND status IN ('preparation','envoye','consulte','signe')) THEN RAISE EXCEPTION 'Une demande de signature est déjà en cours pour ce devis'; END IF;
  INSERT INTO public.signature_requests(quote_id, case_id, quote_number, quote_version, signer_name, signer_email, amount, created_by)
    VALUES (q.id, q.case_id, q.number, q.version, left(btrim(q.customer_name), 200), lower(btrim(q.customer_email)), v_ttc, auth.uid()) RETURNING * INTO r;
  INSERT INTO public.signature_events(request_id, source, title, actor_id) VALUES (r.id, 'application', 'Envoi en signature demandé', auth.uid());
  RETURN jsonb_build_object('request', to_jsonb(r), 'quote', to_jsonb(q), 'days', v_days, 'valid_until', public.quote_valid_until(q),
    'issuer', (SELECT to_jsonb(s) FROM public.company_settings s WHERE s.id = 1));
END $$;

CREATE FUNCTION public.cancel_signature(p_id uuid, p_reason text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.signature_requests; v_reason text := left(btrim(coalesce(p_reason, '')), 300);
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_billing() THEN RAISE EXCEPTION 'Réservé au service administratif et à l’administrateur'; END IF;
  SELECT * INTO r FROM public.signature_requests WHERE id = p_id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Demande introuvable'; END IF;
  IF r.status IN ('annulation', 'annule') THEN RETURN r.status; END IF;
  IF r.status = 'preparation' AND r.created_at > now() - interval '10 minutes' THEN RAISE EXCEPTION 'L’envoi est en cours : réessayez dans quelques minutes'; END IF;
  IF r.status NOT IN ('preparation', 'envoye', 'consulte') THEN RAISE EXCEPTION 'Cette demande ne peut plus être annulée'; END IF;
  IF length(v_reason) < 3 THEN RAISE EXCEPTION 'Indiquez le motif de l’annulation'; END IF;
  UPDATE public.signature_requests SET status = CASE WHEN envelope_id IS NULL THEN 'annule' ELSE 'annulation' END WHERE id = r.id RETURNING * INTO r;
  INSERT INTO public.signature_events(request_id, source, title, actor_id) VALUES (r.id, 'application', 'Annulation demandée · ' || v_reason, auth.uid());
  INSERT INTO public.events(case_id, actor_id, title) VALUES (r.case_id, auth.uid(), 'Demande de signature du devis ' || r.quote_number || ' annulée · ' || v_reason);
  RETURN r.status;
END $$;

/* Relance manuelle, une fois par heure au plus. */
CREATE FUNCTION public.claim_signature_reminder(p_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.signature_requests; q public.quotes;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_billing() THEN RAISE EXCEPTION 'Réservé au service administratif et à l’administrateur'; END IF;
  SELECT * INTO r FROM public.signature_requests WHERE id = p_id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Demande introuvable'; END IF;
  IF r.status NOT IN ('envoye', 'consulte') OR r.expires_at <= now() THEN RAISE EXCEPTION 'Cette demande n’attend plus de signature'; END IF;
  IF greatest(r.sent_at, r.reminded_at) > now() - interval '1 hour' THEN RAISE EXCEPTION 'Le client a été contacté il y a moins d’une heure'; END IF;
  SELECT * INTO q FROM public.quotes WHERE id = r.quote_id;
  UPDATE public.signature_requests SET reminded_at = now() WHERE id = r.id RETURNING * INTO r;
  INSERT INTO public.signature_events(request_id, source, title, actor_id) VALUES (r.id, 'application', 'Relance demandée', auth.uid());
  RETURN jsonb_build_object('request', to_jsonb(r), 'quote', to_jsonb(q), 'valid_until', public.quote_valid_until(q), 'issuer', (SELECT to_jsonb(s) FROM public.company_settings s WHERE s.id = 1));
END $$;

-- 4. Suite de l'envoi et retours de Documenso : serveur uniquement (service_role).
/* Document créé et original archivé, avant tout envoi au client. */
CREATE FUNCTION public.signature_prepared(p_id uuid, p_envelope text, p_item text, p_path text, p_sha256 text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id = 'archives' AND name = p_path) THEN RAISE EXCEPTION 'Original non archivé'; END IF;
  IF p_sha256 IS DISTINCT FROM (SELECT q.final_sha256 FROM public.quotes q JOIN public.signature_requests r ON r.quote_id = q.id WHERE r.id = p_id) THEN RAISE EXCEPTION 'Le document envoyé n’est pas la version finalisée du devis'; END IF;
  UPDATE public.signature_requests SET envelope_id = p_envelope, envelope_item_id = p_item, original_path = p_path, original_sha256 = p_sha256 WHERE id = p_id AND status = 'preparation';
  IF NOT FOUND THEN RAISE EXCEPTION 'Cette demande n’est plus en préparation'; END IF;
END $$;
/* E-mail parti : le devis devient « Envoyé », jamais accepté. */
CREATE FUNCTION public.signature_sent(p_id uuid, p_recipient bigint, p_expires timestamptz, p_note text DEFAULT '') RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.signature_requests;
BEGIN
  UPDATE public.signature_requests SET status = 'envoye', recipient_id = p_recipient, expires_at = p_expires, sent_at = now(), synced_at = now(), error = left(coalesce(p_note, ''), 500)
    WHERE id = p_id AND status = 'preparation' AND envelope_id IS NOT NULL RETURNING * INTO r;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Cette demande n’est plus en préparation'; END IF;
  UPDATE public.quotes SET status = 'Envoyé', sent_at = now(), sent_by = r.created_by, send_origin = 'documenso', send_status = 'Envoyé', send_error = '' WHERE id = r.quote_id AND status IN ('Finalisé', 'Envoyé');
  INSERT INTO public.signature_events(request_id, source, title, actor_id) VALUES (r.id, 'application', 'Envoyé pour signature' || coalesce(' · ' || nullif(p_note, ''), ''), r.created_by);
  INSERT INTO public.events(case_id, actor_id, title) VALUES (r.case_id, r.created_by, 'Devis ' || r.quote_number || ' envoyé pour signature · accord du client attendu');
END $$;

/* Refus du client : mêmes effets que « Refusé par le client » enregistré à la main. */
CREATE FUNCTION public.refuse_signed_quote(p_request public.signature_requests, p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quotes; x uuid; v_label text; v_plate text;
BEGIN
  SELECT * INTO q FROM public.quotes WHERE id = p_request.quote_id FOR UPDATE;
  IF q.status <> 'Envoyé' THEN RETURN; END IF;
  v_label := CASE q.kind WHEN 'complementaire' THEN 'Devis complémentaire ' ELSE 'Devis ' END || q.number;
  SELECT plate INTO v_plate FROM public.cases WHERE id = q.case_id;
  UPDATE public.quotes SET status = 'Refusé', closed_reason = left(p_reason, 1000), closed_at = now() WHERE id = q.id;
  INSERT INTO public.events(case_id, title) VALUES (q.case_id, v_label || ' refusé en ligne par le client' || coalesce(' · ' || nullif(left(p_reason, 500), ''), ''));
  FOR x IN SELECT DISTINCT k.task_id FROM public.task_quote_lines k WHERE k.quote_id = q.id AND NOT EXISTS(SELECT 1 FROM public.task_quote_lines o WHERE o.task_id = k.task_id AND o.quote_id <> q.id) LOOP
    IF NOT public.remove_unstarted_task(x, v_label || ' refusé') THEN UPDATE public.tasks SET needs_quote = true WHERE id = x; END IF;
  END LOOP;
  DELETE FROM public.task_quote_lines WHERE quote_id = q.id;
  IF q.kind = 'initial' THEN PERFORM public.sync_case_quote(q.case_id); END IF;
  PERFORM public.notify_leads(q.case_id, NULL, 'info', v_label || ' refusé par le client · ' || v_plate);
END $$;

/* État lu chez Documenso (jamais celui annoncé par un webhook). Les retours en arrière sont ignorés. */
CREATE FUNCTION public.signature_sync(p_id uuid, p_state text, p_at timestamptz DEFAULT NULL, p_note text DEFAULT '') RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.signature_requests; v_note text := left(btrim(coalesce(p_note, '')), 500); v_new text;
BEGIN
  IF p_state NOT IN ('inchange', 'consulte', 'signe', 'refuse', 'expire', 'annule', 'erreur') THEN RAISE EXCEPTION 'État inconnu'; END IF;
  PERFORM 1 FROM public.cases WHERE id = (SELECT case_id FROM public.signature_requests WHERE id = p_id) FOR UPDATE;
  SELECT * INTO r FROM public.signature_requests WHERE id = p_id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Demande introuvable'; END IF;
  v_new := CASE
    WHEN p_state = 'consulte' AND r.status = 'envoye' THEN 'consulte'
    -- Signé juste avant l'expiration alors qu'une autre demande est partie : la demande reste « expire », signature_accept la fera vérifier.
    WHEN p_state = 'signe' AND r.status = 'expire' AND EXISTS(SELECT 1 FROM public.signature_requests o WHERE o.quote_id = r.quote_id AND o.status IN ('preparation','envoye','consulte','signe')) THEN r.status
    WHEN p_state = 'signe' AND r.status IN ('preparation', 'envoye', 'consulte', 'expire') THEN 'signe'
    WHEN p_state = 'refuse' AND r.status IN ('envoye', 'consulte', 'annulation') THEN 'refuse'
    WHEN p_state = 'expire' AND r.status IN ('envoye', 'consulte') THEN 'expire'
    WHEN p_state = 'annule' AND r.status IN ('preparation', 'envoye', 'consulte', 'annulation') THEN 'annule'
    WHEN p_state = 'erreur' AND r.status = 'preparation' THEN 'erreur'
    ELSE r.status END;
  UPDATE public.signature_requests SET status = v_new, synced_at = now(),
    opened_at = CASE WHEN p_state = 'consulte' THEN coalesce(opened_at, p_at, now()) ELSE opened_at END,
    signed_at = CASE WHEN p_state = 'signe' THEN coalesce(signed_at, p_at) ELSE signed_at END,
    refusal_reason = CASE WHEN v_new = 'refuse' THEN v_note ELSE refusal_reason END,
    error = CASE WHEN p_state = 'erreur' OR (p_state = 'inchange' AND v_note <> '') THEN v_note WHEN v_new <> r.status THEN '' ELSE error END
    WHERE id = r.id;
  IF v_new = r.status THEN RETURN v_new; END IF;
  INSERT INTO public.signature_events(request_id, source, title) VALUES (r.id, 'controle', CASE v_new WHEN 'consulte' THEN 'Devis consulté par le client' WHEN 'signe' THEN 'Signé chez Documenso · contrôle et archivage'
    WHEN 'refuse' THEN 'Refusé par le client' WHEN 'expire' THEN 'Lien de signature expiré' WHEN 'annule' THEN 'Demande révoquée' ELSE 'Échec de l’envoi' END || coalesce(' · ' || nullif(v_note, ''), ''));
  IF v_new = 'refuse' AND r.status <> 'annulation' THEN PERFORM public.refuse_signed_quote(r, v_note);
  ELSIF v_new = 'expire' THEN INSERT INTO public.events(case_id, title) VALUES (r.case_id, 'Lien de signature du devis ' || r.quote_number || ' expiré');
  ELSIF v_new = 'annule' AND r.status <> 'annulation' THEN PERFORM public.notify_leads(r.case_id, NULL, 'info', 'Demande de signature du devis ' || r.quote_number || ' annulée dans Documenso');
  ELSIF v_new = 'erreur' THEN INSERT INTO public.events(case_id, actor_id, title) VALUES (r.case_id, r.created_by, 'Échec de l’envoi en signature du devis ' || r.quote_number);
  END IF;
  RETURN v_new;
END $$;

/*
 * Accord signé. Tout est vérifié puis enregistré dans une seule transaction ; au moindre écart le devis n'est PAS accepté,
 * la demande passe à « a_verifier » et l'équipe est prévenue. Rejouable sans effet. Ne réceptionne jamais le véhicule.
 */
CREATE FUNCTION public.signature_accept(p_id uuid, p_data jsonb) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.signature_requests; q public.quotes; c public.cases; v_at timestamptz := (p_data->>'signed_at')::timestamptz; v_why text; v_label text; k text;
BEGIN
  SELECT * INTO c FROM public.cases WHERE id = (SELECT case_id FROM public.signature_requests WHERE id = p_id) FOR UPDATE;
  SELECT * INTO q FROM public.quotes WHERE id = (SELECT quote_id FROM public.signature_requests WHERE id = p_id) FOR UPDATE;
  SELECT * INTO r FROM public.signature_requests WHERE id = p_id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Demande introuvable'; END IF;
  IF r.status IN ('accepte', 'a_verifier') THEN RETURN r.status; END IF;
  -- Pièces manquantes : erreur, la demande garde son état intermédiaire et sera reprise.
  FOREACH k IN ARRAY ARRAY['signed', 'certificate', 'audit'] LOOP
    IF coalesce(p_data->>(k || '_sha256'), '') !~ '^[0-9a-f]{64}$' OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id = 'archives' AND name = p_data->>(k || '_path')) THEN RAISE EXCEPTION 'Pièce non archivée : %', k; END IF;
  END LOOP;
  IF p_data->>'proof_path' NOT LIKE r.case_id || '/accord-%' OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id = 'dossiers' AND name = p_data->>'proof_path') THEN RAISE EXCEPTION 'Justificatif non déposé dans le dossier'; END IF;
  IF v_at IS NULL THEN RAISE EXCEPTION 'Date de signature absente'; END IF;

  v_why := CASE
    WHEN r.envelope_id IS NULL OR p_data->>'envelope_id' IS DISTINCT FROM r.envelope_id OR p_data->>'external_id' IS DISTINCT FROM r.id::text THEN 'le document signé n’est pas celui de cette demande'
    WHEN r.recipient_id IS NOT NULL AND (p_data->>'recipient_id')::bigint IS DISTINCT FROM r.recipient_id OR lower(btrim(coalesce(p_data->>'signer_email', ''))) <> r.signer_email THEN 'le signataire n’est pas le destinataire prévu'
    WHEN p_data->>'verified_at' IS NULL THEN 'le code de vérification reçu par e-mail n’a pas été validé'
    WHEN p_data->>'original_sha256' IS DISTINCT FROM r.original_sha256 OR r.original_sha256 IS DISTINCT FROM q.final_sha256 THEN 'le document original a changé'
    WHEN r.status NOT IN ('preparation', 'envoye', 'consulte', 'signe') THEN 'la demande était annulée ou close'
    WHEN q.status <> 'Envoyé' THEN 'le devis est « ' || q.status || ' »'
    WHEN q.version <> r.quote_version OR q.number <> r.quote_number OR public.document_ttc(q.lines, q.vat_rate) <> r.amount THEN 'la version signée n’est pas la version actuelle du devis'
    WHEN c.returned_at IS NOT NULL OR c.closed_at IS NOT NULL THEN 'le dossier est clos'
    WHEN v_at < r.created_at OR v_at > now() + interval '5 minutes' THEN 'la date de signature est incohérente'
    WHEN (v_at AT TIME ZONE 'Europe/Paris')::date > public.quote_valid_until(q) THEN 'le devis avait dépassé ses 30 jours de validité' END;

  UPDATE public.signature_requests SET status = CASE WHEN v_why IS NULL THEN 'accepte' ELSE 'a_verifier' END, error = coalesce('Signature non retenue : ' || v_why, ''), signed_at = v_at, verified_at = (p_data->>'verified_at')::timestamptz, accepted_at = CASE WHEN v_why IS NULL THEN now() END, synced_at = now(),
    signed_path = p_data->>'signed_path', signed_sha256 = p_data->>'signed_sha256', certificate_path = p_data->>'certificate_path', certificate_sha256 = p_data->>'certificate_sha256', audit_path = p_data->>'audit_path', audit_sha256 = p_data->>'audit_sha256' WHERE id = r.id;
  IF v_why IS NOT NULL THEN
    INSERT INTO public.signature_events(request_id, source, title) VALUES (r.id, 'controle', 'Signature non retenue · ' || v_why);
    INSERT INTO public.events(case_id, title) VALUES (r.case_id, 'Devis ' || r.quote_number || ' signé mais non accepté · ' || v_why);
    PERFORM public.notify_leads(r.case_id, NULL, 'info', 'Signature à vérifier · devis ' || r.quote_number || ' · ' || v_why || ' · ' || c.plate);
    RETURN 'a_verifier';
  END IF;

  v_label := CASE q.kind WHEN 'complementaire' THEN 'Devis complémentaire ' ELSE 'Devis ' END || q.number;
  -- Collaborateur responsable de l'accord : celui qui a vérifié et envoyé la demande.
  UPDATE public.quotes SET status = 'Accepté', accepted_at = v_at, accepted_recorded_at = now(), accepted_method = 'Signature', accepted_by = r.created_by, accepted_name = r.signer_name, accepted_amount = r.amount, accepted_proof_path = p_data->>'proof_path' WHERE id = q.id;
  INSERT INTO public.signature_events(request_id, source, title) VALUES (r.id, 'controle', 'Signature vérifiée et archivée · devis accepté');
  INSERT INTO public.events(case_id, title) VALUES (r.case_id, v_label || ' accepté par ' || r.signer_name || ' · signature électronique · ' || replace(to_char(r.amount, 'FM999999990.00'), '.', ',') || ' € TTC');
  IF q.kind = 'initial' THEN
    PERFORM public.sync_case_quote(c.id);
    PERFORM public.notify_leads(c.id, NULL, 'info', v_label || ' signé par le client · réception à ' || CASE WHEN c.reception_at IS NULL THEN 'planifier' ELSE 'confirmer' END || ' · ' || c.plate);
  ELSE PERFORM public.notify_leads(c.id, NULL, 'info', v_label || ' signé par le client · travaux supplémentaires autorisés · ' || c.plate); END IF;
  RETURN 'accepte';
END $$;

/* Réserve l'unique envoi de la copie signée au client. */
CREATE FUNCTION public.claim_signature_copy(p_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.signature_requests SET copy_sent_at = now(), error = '' WHERE id = p_id AND status = 'accepte' AND copy_sent_at IS NULL;
  RETURN FOUND;
END $$;

/* Webhook authentifié : retrouve la demande et écarte un événement déjà reçu. Il ne change aucun état. */
CREATE FUNCTION public.signature_webhook(p_envelope text, p_event text, p_key text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  SELECT id INTO v_id FROM public.signature_requests WHERE envelope_id = p_envelope;
  IF v_id IS NULL THEN RETURN NULL; END IF;
  INSERT INTO public.signature_events(request_id, source, title, dedupe_key) VALUES (v_id, 'webhook', left('Événement reçu · ' || p_event, 500), p_key) ON CONFLICT (dedupe_key) DO NOTHING;
  RETURN v_id;
END $$;

/* Demandes à recontrôler : tout ce qui n'est pas terminé, les plus anciennement contrôlées d'abord. */
CREATE FUNCTION public.signature_pending(p_limit integer DEFAULT 50) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.signature_requests
  WHERE status IN ('envoye', 'consulte', 'signe', 'annulation') OR (status = 'preparation' AND created_at < now() - interval '10 minutes')
    OR (status = 'accepte' AND copy_sent_at IS NULL AND accepted_at > now() - interval '1 day')
    OR (status = 'expire' AND created_at > now() - interval '60 days' AND synced_at < now() - interval '12 hours')
  ORDER BY (status IN ('signe', 'annulation')) DESC, synced_at NULLS FIRST LIMIT least(p_limit, 200)
$$;

-- 5. Affichage.
/* Champ calculé : état de la dernière demande de signature du devis, '' sans demande. */
CREATE FUNCTION public.signature_state(q public.quotes) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.is_office() THEN coalesce((SELECT CASE WHEN r.status IN ('envoye', 'consulte') AND r.expires_at <= now() THEN 'expire' ELSE r.status END FROM public.signature_requests r WHERE r.quote_id = q.id ORDER BY r.created_at DESC LIMIT 1), '') END
$$;
CREATE FUNCTION public.signature_counts() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_office() THEN RAISE EXCEPTION 'Accès réservé'; END IF;
  RETURN (SELECT jsonb_build_object(
    'a_envoyer', count(*) FILTER (WHERE q.status = 'Finalisé' AND s.state IN ('', 'annule') AND public.quote_valid_until(q) >= (now() AT TIME ZONE 'Europe/Paris')::date),
    'en_attente', count(*) FILTER (WHERE s.state IN ('preparation', 'envoye', 'consulte', 'signe')),
    'signes', count(*) FILTER (WHERE s.state = 'accepte'), 'refuses', count(*) FILTER (WHERE s.state = 'refuse'),
    'expires', count(*) FILTER (WHERE s.state = 'expire'), 'erreurs', count(*) FILTER (WHERE s.state IN ('erreur', 'a_verifier')))
    FROM public.quotes q CROSS JOIN LATERAL (SELECT public.signature_state(q) AS state) s);
END $$;

REVOKE ALL ON FUNCTION public.guard_signature_request(), public.guard_signed_quote(), public.claim_signature(uuid,text,numeric), public.cancel_signature(uuid,text), public.claim_signature_reminder(uuid),
  public.signature_prepared(uuid,text,text,text,text), public.signature_sent(uuid,bigint,timestamptz,text), public.refuse_signed_quote(public.signature_requests,text), public.signature_sync(uuid,text,timestamptz,text), public.signature_accept(uuid,jsonb),
  public.claim_signature_copy(uuid), public.signature_webhook(text,text,text), public.signature_pending(integer), public.signature_state(public.quotes), public.signature_counts() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_signature(uuid,text,numeric), public.cancel_signature(uuid,text), public.claim_signature_reminder(uuid), public.signature_state(public.quotes), public.signature_counts() TO authenticated;
GRANT EXECUTE ON FUNCTION public.signature_prepared(uuid,text,text,text,text), public.signature_sent(uuid,bigint,timestamptz,text), public.signature_sync(uuid,text,timestamptz,text), public.signature_accept(uuid,jsonb),
  public.claim_signature_copy(uuid), public.signature_webhook(text,text,text), public.signature_pending(integer) TO service_role;
