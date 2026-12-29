-- Aucun véhicule n'est réceptionné pour réparation sans devis accepté, valide et rattaché à ce dossier.
-- Ajouts uniquement : aucune colonne existante n'est modifiée. Les véhicules déjà présents sont marqués « historique ».
CREATE FUNCTION pg_temp.patch(f regprocedure, old text, new text, n integer DEFAULT 1) RETURNS void LANGUAGE plpgsql AS $$
DECLARE src text := pg_get_functiondef(f); found integer := (length(src) - length(replace(src, old, ''))) / length(old);
BEGIN
  IF found <> n THEN RAISE EXCEPTION '% : passage trouvé % fois au lieu de % : %', f, found, n, left(old, 80); END IF;
  EXECUTE replace(src, old, new);
END $$;

-- 1. Devis : versions, annulation, accord complet, devis complémentaire.
ALTER TABLE public.quotes
  ADD COLUMN kind text NOT NULL DEFAULT 'initial' CHECK (kind IN ('initial', 'complementaire')),
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD COLUMN previous_id uuid REFERENCES public.quotes(id),
  ADD COLUMN external_reference text NOT NULL DEFAULT '' CHECK (length(external_reference) <= 80),
  ADD COLUMN accepted_name text NOT NULL DEFAULT '' CHECK (length(accepted_name) <= 200),
  ADD COLUMN accepted_amount numeric,
  ADD COLUMN accepted_recorded_at timestamptz,
  ADD COLUMN closed_reason text NOT NULL DEFAULT '' CHECK (length(closed_reason) <= 1000),
  ADD COLUMN closed_by uuid,
  ADD COLUMN closed_at timestamptz,
  ADD COLUMN expiry_notified boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT quotes_status_check CHECK (status IN ('Brouillon', 'Envoyé', 'Accepté', 'Refusé', 'Annulé', 'Remplacé', 'Facturé'));
CREATE UNIQUE INDEX quotes_previous_idx ON public.quotes(previous_id) WHERE previous_id IS NOT NULL;

-- Travail découvert après la réception et absent des devis acceptés.
ALTER TABLE public.tasks ADD COLUMN needs_quote boolean NOT NULL DEFAULT false;

-- 2. Réception physique et rendez-vous, distincts de la création du dossier (`created_at`, `entry_date`).
ALTER TABLE public.cases
  ADD COLUMN reception_origin text NOT NULL DEFAULT '' CHECK (reception_origin IN ('', 'devis', 'historique')),
  ADD COLUMN received_at timestamptz,
  ADD COLUMN received_by uuid,
  ADD COLUMN reception_quote_id uuid REFERENCES public.quotes(id),
  ADD COLUMN reception_inspection_id uuid REFERENCES public.inspections(id),
  ADD COLUMN estimate_at timestamptz,
  ADD COLUMN reception_at timestamptz,
  ADD COLUMN reception_confirmed_at timestamptz,
  ADD CONSTRAINT cases_reception_devis_check CHECK (reception_origin <> 'devis' OR (received_at IS NOT NULL AND received_by IS NOT NULL AND reception_quote_id IS NOT NULL AND reception_inspection_id IS NOT NULL)),
  ADD CONSTRAINT cases_reception_confirmed_check CHECK (reception_confirmed_at IS NULL OR reception_at IS NOT NULL);

-- Présence prouvée avant cette règle : état des lieux d'entrée signé, travaux commencés ou véhicule déjà rendu.
-- La date vient de la signature ; sans signature, elle reste vide.
UPDATE public.cases c SET reception_origin = 'historique',
    received_at = (SELECT min(i.signed_at) FROM public.inspections i WHERE i.case_id = c.id AND i.kind = 'reception' AND i.signed_at IS NOT NULL)
  WHERE c.returned_at IS NOT NULL
    OR EXISTS(SELECT 1 FROM public.inspections i WHERE i.case_id = c.id AND i.kind = 'reception' AND i.signed_at IS NOT NULL)
    OR EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id = c.id AND (t.status IN ('En cours de réparation', 'Terminée') OR t.worked_seconds > 0 OR t.timer_started_at IS NOT NULL));

-- 3. Règle centrale.
/* Le PDF du devis annonce 30 jours à compter de sa date d'émission. */
CREATE FUNCTION public.quote_valid_until(q public.quotes) RETURNS date LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT (q.created_at AT TIME ZONE 'Europe/Paris')::date + 30
$$;
/* Devis initial qui fait foi pour le dossier : l'accepté le plus récent, sinon le plus avancé. */
CREATE FUNCTION public.current_quote(p_case uuid) RETURNS public.quotes LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT q.* FROM public.quotes q WHERE q.case_id = p_case AND q.kind = 'initial'
  ORDER BY array_position(ARRAY['Accepté', 'Facturé', 'Envoyé', 'Brouillon', 'Refusé', 'Annulé', 'Remplacé'], CASE q.status WHEN 'Facturé' THEN 'Accepté' ELSE q.status END), q.accepted_at DESC NULLS LAST, q.created_at DESC, q.id LIMIT 1
$$;
CREATE FUNCTION public.quote_state_of(p_case uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT CASE WHEN q.status IN ('Accepté', 'Facturé') THEN 'accepte' WHEN q.status = 'Refusé' THEN 'refuse' WHEN q.status IN ('Annulé', 'Remplacé') THEN 'annule'
      WHEN public.quote_valid_until(q) < (now() AT TIME ZONE 'Europe/Paris')::date THEN 'expire' WHEN q.status = 'Envoyé' THEN 'envoye' ELSE 'brouillon' END
    FROM public.current_quote(p_case) q WHERE q.id IS NOT NULL), 'aucun')
$$;
/* Champ calculé lu avec le dossier. */
CREATE FUNCTION public.quote_state(c public.cases) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.can_read_case(c.id) THEN public.quote_state_of(c.id) END
$$;
/* Le véhicule est-il physiquement entré à l'atelier pour ce dossier ? */
CREATE OR REPLACE FUNCTION public.reception_ok(p_case uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(SELECT 1 FROM public.cases WHERE id = p_case AND reception_origin <> '')
$$;
CREATE FUNCTION public.reception_check(p_case uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.cases; q public.quotes; v_state text; v_code text; v_detail text;
BEGIN
  SELECT * INTO c FROM public.cases WHERE id = p_case;
  IF c.id IS NULL THEN RETURN jsonb_build_object('allowed', false, 'code', 'dossier', 'message', 'Dossier introuvable'); END IF;
  IF c.reception_origin <> '' THEN RETURN jsonb_build_object('allowed', false, 'code', 'deja_recu', 'message', 'Ce véhicule est déjà réceptionné pour ce dossier'); END IF;
  IF c.returned_at IS NOT NULL OR c.closed_at IS NOT NULL THEN RETURN jsonb_build_object('allowed', false, 'code', 'dossier_clos', 'message', 'Ce dossier est clos'); END IF;
  IF NOT EXISTS(SELECT 1 FROM public.vehicles v WHERE v.id = c.vehicle_id AND v.plate_key = regexp_replace(upper(c.plate), '[^A-Z0-9]', '', 'g')) THEN
    RETURN jsonb_build_object('allowed', false, 'code', 'vehicule', 'message', 'Le véhicule du dossier ne correspond à aucune fiche véhicule : rattachez-la d’abord'); END IF;
  v_state := public.quote_state_of(c.id);
  IF v_state = 'accepte' THEN
    q := public.current_quote(c.id);
    RETURN jsonb_build_object('allowed', true, 'code', 'ok', 'message', '', 'quote_id', q.id);
  END IF;
  v_detail := CASE v_state WHEN 'aucun' THEN 'Aucun devis n’existe pour ce dossier.' WHEN 'brouillon' THEN 'Le devis est encore en préparation.' WHEN 'envoye' THEN 'Le devis est envoyé, la réponse du client est attendue.'
    WHEN 'expire' THEN 'Le devis a dépassé ses 30 jours de validité.' WHEN 'refuse' THEN 'Le client a refusé le devis.' ELSE 'Le devis a été annulé.' END;
  RETURN jsonb_build_object('allowed', false, 'code', 'devis_' || v_state, 'message', 'La réception du véhicule est impossible tant que le devis n’a pas été accepté par le client. ' || v_detail);
END $$;
CREATE FUNCTION public.assert_reception(p_case uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb;
BEGIN
  -- Le devis est verrouillé jusqu'à la fin de l'opération : une annulation simultanée attend, puis se heurte à la réception.
  PERFORM 1 FROM public.quotes WHERE case_id = p_case ORDER BY id FOR UPDATE;
  r := public.reception_check(p_case);
  IF NOT (r->>'allowed')::boolean THEN RAISE EXCEPTION '%', r->>'message'; END IF;
  RETURN (r->>'quote_id')::uuid;
END $$;
/* Vérification demandée par l'écran : un refus est inscrit au dossier et signalé une seule fois par heure. */
CREATE FUNCTION public.reception_gate(p_case uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb; c public.cases; v_title text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_supervisor() THEN RAISE EXCEPTION 'Réservé à l’accueil et à l’encadrement'; END IF;
  SELECT * INTO c FROM public.cases WHERE id = p_case FOR UPDATE;
  r := public.reception_check(p_case);
  IF NOT (r->>'allowed')::boolean AND c.id IS NOT NULL AND r->>'code' LIKE 'devis\_%' THEN
    v_title := 'Tentative de réception bloquée · ' || replace(r->>'code', 'devis_', 'devis ');
    INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), v_title);
    IF NOT EXISTS(SELECT 1 FROM public.notifications WHERE case_id = c.id AND title LIKE 'Tentative de réception bloquée%' AND created_at > now() - interval '1 hour') THEN
      PERFORM public.notify_leads(c.id, NULL, 'info', v_title || ' · ' || c.plate);
    END IF;
  END IF;
  RETURN r;
END $$;

-- 4. Garde-fous de la base : ils valent aussi pour un appel direct et pour le rôle de service.
CREATE FUNCTION public.guard_case_reception() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.reception_origin <> '' OR NEW.received_at IS NOT NULL OR NEW.reception_quote_id IS NOT NULL OR NEW.reception_confirmed_at IS NOT NULL OR NEW.returned_at IS NOT NULL THEN
      RAISE EXCEPTION 'Un dossier se crée avant la réception du véhicule'; END IF;
    RETURN NEW;
  END IF;
  IF (NEW.reception_origin, NEW.received_at, NEW.received_by, NEW.reception_quote_id, NEW.reception_inspection_id) IS DISTINCT FROM (OLD.reception_origin, OLD.received_at, OLD.received_by, OLD.reception_quote_id, OLD.reception_inspection_id) THEN
    IF OLD.reception_origin <> '' THEN RAISE EXCEPTION 'Ce véhicule est déjà réceptionné pour ce dossier'; END IF;
    IF NEW.reception_origin <> 'devis' THEN RAISE EXCEPTION 'Réception invalide'; END IF;
    IF NEW.reception_quote_id IS DISTINCT FROM public.assert_reception(OLD.id) THEN RAISE EXCEPTION 'Le devis indiqué n’est pas le devis accepté de ce dossier'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.inspections i WHERE i.id = NEW.reception_inspection_id AND i.case_id = OLD.id AND i.kind = 'reception' AND i.status = 'signe') THEN
      RAISE EXCEPTION 'La réception s’enregistre avec l’état des lieux d’entrée signé'; END IF;
    NEW.received_at := now();
  END IF;
  IF NEW.reception_origin <> '' AND (NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id AND OLD.vehicle_id IS NOT NULL OR NEW.plate IS DISTINCT FROM OLD.plate) THEN
    RAISE EXCEPTION 'Le véhicule d’un dossier réceptionné ne change pas'; END IF;
  IF NEW.reception_confirmed_at IS NOT NULL AND OLD.reception_confirmed_at IS NULL THEN PERFORM public.assert_reception(OLD.id); END IF;
  IF NEW.returned_at IS NOT NULL AND OLD.returned_at IS NULL AND NEW.reception_origin = '' THEN
    RAISE EXCEPTION 'Ce véhicule n’a pas été réceptionné : classez le dossier sans suite'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_case_reception BEFORE INSERT OR UPDATE ON public.cases FOR EACH ROW EXECUTE FUNCTION public.guard_case_reception();

CREATE FUNCTION public.guard_quote() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'Brouillon' THEN RAISE EXCEPTION 'Un devis envoyé, accepté ou clos ne se supprime pas'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.case_id, NEW.number, NEW.kind, NEW.version, NEW.previous_id, NEW.created_at) IS DISTINCT FROM (OLD.case_id, OLD.number, OLD.kind, OLD.version, OLD.previous_id, OLD.created_at) THEN
      RAISE EXCEPTION 'L’identité d’un devis ne change pas'; END IF;
    IF OLD.status <> 'Brouillon' AND (NEW.lines, NEW.vat_rate, NEW.customer_name, NEW.vehicle, NEW.insurance) IS DISTINCT FROM (OLD.lines, OLD.vat_rate, OLD.customer_name, OLD.vehicle, OLD.insurance) THEN
      RAISE EXCEPTION 'Seul un devis en brouillon est modifiable : préparez une nouvelle version'; END IF;
    IF OLD.accepted_at IS NOT NULL AND (NEW.accepted_at, NEW.accepted_method, NEW.accepted_by, NEW.accepted_name, NEW.accepted_amount, NEW.accepted_proof_path)
        IS DISTINCT FROM (OLD.accepted_at, OLD.accepted_method, OLD.accepted_by, OLD.accepted_name, OLD.accepted_amount, OLD.accepted_proof_path) THEN
      RAISE EXCEPTION 'L’accord enregistré ne se modifie pas'; END IF;
    IF NEW.status = OLD.status THEN RETURN NEW; END IF;
    IF NOT (CASE OLD.status WHEN 'Brouillon' THEN NEW.status <> 'Facturé' WHEN 'Envoyé' THEN NEW.status IN ('Accepté', 'Refusé', 'Annulé', 'Remplacé') WHEN 'Accepté' THEN NEW.status IN ('Facturé', 'Annulé', 'Remplacé') ELSE false END) THEN
      RAISE EXCEPTION 'Un devis « % » ne peut pas devenir « % »', OLD.status, NEW.status; END IF;
    IF OLD.status = 'Accepté' AND NEW.status IN ('Annulé', 'Remplacé') AND EXISTS(SELECT 1 FROM public.cases WHERE reception_quote_id = OLD.id OR (id = OLD.case_id AND reception_origin <> '' AND OLD.kind = 'initial')) THEN
      RAISE EXCEPTION 'Le véhicule est réceptionné sur ce devis : préparez un devis complémentaire'; END IF;
  END IF;
  IF NEW.status IN ('Accepté', 'Facturé') AND (TG_OP = 'INSERT' OR OLD.status NOT IN ('Accepté', 'Facturé')) THEN
    IF NEW.accepted_at IS NULL OR coalesce(NEW.accepted_method, '') = '' OR NEW.accepted_name = '' OR NEW.accepted_amount IS NULL OR NEW.accepted_proof_path = '' OR NEW.accepted_by IS NULL THEN
      RAISE EXCEPTION 'Accord incomplet : date, mode, signataire, montant et justificatif sont obligatoires'; END IF;
    IF (NEW.accepted_at AT TIME ZONE 'Europe/Paris')::date > public.quote_valid_until(NEW) THEN RAISE EXCEPTION 'Ce devis a dépassé ses 30 jours de validité : préparez une nouvelle version'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_quote BEFORE INSERT OR UPDATE OR DELETE ON public.quotes FOR EACH ROW EXECUTE FUNCTION public.guard_quote();

/* Motif qui empêche de commencer une intervention, ou NULL. */
CREATE FUNCTION public.start_refusal(p_case uuid, p_task uuid, p_needs_quote boolean) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN NOT public.reception_ok(p_case) THEN 'Véhicule non réceptionné : faites d’abord signer l’état des lieux d’entrée'
    WHEN EXISTS(SELECT 1 FROM public.task_quote_lines l JOIN public.quotes q ON q.id = l.quote_id WHERE l.task_id = p_task AND q.status NOT IN ('Accepté', 'Facturé')) THEN 'Travaux supplémentaires non acceptés : le client doit d’abord accepter le devis complémentaire'
    WHEN p_needs_quote THEN 'Travail supplémentaire : préparez un devis complémentaire et enregistrez l’accord du client' END
$$;
/* Champ calculé : travail supplémentaire en attente de l'accord du client. */
CREATE FUNCTION public.quote_hold(t public.tasks) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.can_read_case(t.case_id) AND (t.needs_quote OR EXISTS(SELECT 1 FROM public.task_quote_lines l JOIN public.quotes q ON q.id = l.quote_id WHERE l.task_id = t.id AND q.status NOT IN ('Accepté', 'Facturé')))
$$;
CREATE FUNCTION public.guard_task_start() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v text;
BEGIN
  IF (NEW.status IN ('En cours de réparation', 'Terminée') AND (TG_OP = 'INSERT' OR OLD.status NOT IN ('En cours de réparation', 'Terminée')))
     OR (NEW.timer_started_at IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.timer_started_at IS NULL)) THEN
    v := public.start_refusal(NEW.case_id, NEW.id, NEW.needs_quote);
    IF v IS NOT NULL THEN RAISE EXCEPTION '%', v; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_task_start BEFORE INSERT OR UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.guard_task_start();
CREATE FUNCTION public.guard_task_time() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.reception_ok((SELECT case_id FROM public.tasks WHERE id = NEW.task_id)) THEN RAISE EXCEPTION 'Véhicule non réceptionné : aucun temps de travail ne peut être compté'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_task_time BEFORE INSERT ON public.task_time_log FOR EACH ROW EXECUTE FUNCTION public.guard_task_time();
CREATE TRIGGER guard_member_time BEFORE INSERT OR UPDATE ON public.task_members FOR EACH ROW WHEN (NEW.timer_started_at IS NOT NULL) EXECUTE FUNCTION public.guard_task_time();

-- 5. État affiché du dossier, une seule définition côté base.
CREATE FUNCTION public.case_status(c public.cases) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN c.returned_at IS NOT NULL THEN 'Restitué'
    WHEN c.closed_at IS NOT NULL THEN 'Classé sans suite'
    WHEN c.reception_origin = '' THEN CASE public.quote_state_of(c.id) WHEN 'accepte' THEN CASE WHEN c.reception_confirmed_at IS NOT NULL THEN 'Réception planifiée' ELSE 'Réception à planifier' END
      WHEN 'envoye' THEN 'En attente d’acceptation' WHEN 'brouillon' THEN 'Devis en préparation' WHEN 'expire' THEN 'Devis expiré' WHEN 'refuse' THEN 'Devis refusé' ELSE 'Devis à préparer' END
    WHEN c.quote_validated_at IS NULL THEN 'Devis à régulariser'
    WHEN public.work_done(c.id) THEN CASE WHEN c.quality_checked_at IS NULL THEN 'En attente de contrôle qualité' ELSE 'Prêt à restituer' END
    WHEN EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id = c.id AND t.status = 'En attente de pièces') THEN 'En attente de pièces'
    WHEN EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id = c.id AND t.status = 'Bloquée') THEN 'Bloqué'
    WHEN EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id = c.id AND (t.status = 'En cours de réparation' OR (t.status = 'Terminée' AND NOT t.before_quote))) THEN 'En réparation'
    WHEN NOT EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id = c.id AND t.status <> 'Terminée')
      OR EXISTS(SELECT 1 FROM public.tasks t WHERE t.case_id = c.id AND t.status <> 'Terminée' AND t.assignee_id IS NULL) THEN 'En attente d’affectation'
    ELSE 'À planifier' END
$$;

-- 6. Devis : accord complet, annulation, nouvelle version, devis fait ailleurs.
/* Recopie dans le dossier l'accord du devis initial qui fait foi. Sans accord restant, un rendez-vous confirmé redevient provisoire. */
CREATE FUNCTION public.sync_case_quote(p_case uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.cases; q public.quotes := public.current_quote(p_case);
BEGIN
  SELECT * INTO c FROM public.cases WHERE id = p_case FOR UPDATE;
  IF q.status IN ('Accepté', 'Facturé') THEN
    UPDATE public.cases SET quote_reference = q.number, quote_validated_at = q.accepted_at, quote_method = q.accepted_method, quote_validated_by = q.accepted_by WHERE id = c.id;
  ELSIF c.reception_origin = '' THEN
    UPDATE public.cases SET quote_reference = '', quote_validated_at = NULL, quote_method = NULL, quote_validated_by = NULL, reception_confirmed_at = NULL WHERE id = c.id;
    IF c.reception_confirmed_at IS NOT NULL THEN
      INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), 'Rendez-vous de réception bloqué · le devis n’est plus accepté');
      PERFORM public.notify_leads(c.id, NULL, 'info', 'Réception du ' || to_char(c.reception_at AT TIME ZONE 'Europe/Paris', 'DD/MM à HH24:MI') || ' bloquée, devis plus accepté · ' || c.plate);
    END IF;
  END IF;
END $$;
/* Retire une intervention jamais commencée ; elle est conservée dans l'historique du dossier. */
CREATE FUNCTION public.remove_unstarted_task(p_task uuid, p_reason text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.tasks;
BEGIN
  SELECT * INTO t FROM public.tasks WHERE id = p_task FOR UPDATE;
  IF t.id IS NULL OR t.status IN ('En cours de réparation', 'Terminée') OR t.worked_seconds > 0 OR EXISTS(SELECT 1 FROM public.task_time_log WHERE task_id = t.id) OR EXISTS(SELECT 1 FROM public.part_requests WHERE task_id = t.id) THEN RETURN false; END IF;
  PERFORM public.notify_people(t.case_id, NULL, 'reaffectation', 'Intervention retirée de votre liste · ' || t.title, public.task_people(t.id));
  DELETE FROM public.tasks WHERE id = t.id;
  INSERT INTO public.events(case_id, actor_id, title) VALUES (t.case_id, auth.uid(), 'Intervention retirée · ' || t.title || ' · ' || left(p_reason, 500));
  RETURN true;
END $$;
CREATE FUNCTION public.drop_extra_task(p_task uuid, p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_lead() THEN RAISE EXCEPTION 'Réservé à l’administrateur et au chef d’atelier'; END IF;
  PERFORM 1 FROM public.cases WHERE id = (SELECT case_id FROM public.tasks WHERE id = p_task) AND returned_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Intervention introuvable'; END IF;
  IF length(v_reason) < 3 THEN RAISE EXCEPTION 'Indiquez le motif'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.tasks t WHERE t.id = p_task AND public.start_refusal(t.case_id, t.id, t.needs_quote) LIKE 'Trava%') THEN RAISE EXCEPTION 'Seul un travail supplémentaire non accepté peut être abandonné'; END IF;
  IF NOT public.remove_unstarted_task(p_task, 'abandonnée : ' || v_reason) THEN RAISE EXCEPTION 'Cette intervention est commencée ou des pièces lui sont rattachées'; END IF;
END $$;

ALTER FUNCTION public.quote_action(text, uuid, jsonb) RENAME TO quote_action_base;
SELECT pg_temp.patch('public.quote_action_base(text,uuid,jsonb)', 'SELECT * INTO c FROM public.cases WHERE id=(p_data->>''case_id'')::uuid;', 'SELECT * INTO c FROM public.cases WHERE id=(p_data->>''case_id'')::uuid FOR UPDATE;');
SELECT pg_temp.patch('public.quote_action_base(text,uuid,jsonb)', 'created_by,insurance,template)
      VALUES', 'created_by,insurance,template,kind)
      VALUES');
SELECT pg_temp.patch('public.quote_action_base(text,uuid,jsonb)', 'auth.uid(),ins,v_tpl) RETURNING', 'auth.uid(),ins,v_tpl,CASE WHEN c.reception_origin<>'''' AND public.quote_state_of(c.id)=''accepte'' THEN ''complementaire'' ELSE ''initial'' END) RETURNING');
SELECT pg_temp.patch('public.quote_action_base(text,uuid,jsonb)', '''Devis créé · ''||number', 'CASE kind WHEN ''complementaire'' THEN ''Devis complémentaire créé · '' ELSE ''Devis créé · '' END||number');
CREATE FUNCTION public.quote_action(p_action text, p_id uuid, p_data jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.quotes; c public.cases; v_case uuid; result uuid; v_reason text := left(btrim(coalesce(p_data->>'reason', '')), 1000); v_at timestamptz; v_proof text; v_name text; v_amount numeric; v_ref text; v_new public.quotes;
  l record; v_lines jsonb; v_line integer; v_used integer[] := '{}'; x uuid; v_label text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_billing() THEN RAISE EXCEPTION 'Les devis et factures sont réservés au service administratif et à l’administrateur'; END IF;
  -- Toujours le dossier avant le devis, comme la réception : pas d'attente croisée.
  SELECT case_id INTO v_case FROM public.quotes WHERE id = p_id;
  IF v_case IS NOT NULL THEN PERFORM 1 FROM public.cases WHERE id = v_case FOR UPDATE; END IF;

  IF p_action = 'save' THEN
    IF p_id IS NOT NULL THEN SELECT * INTO q FROM public.quotes WHERE id = p_id FOR UPDATE; END IF;
    result := public.quote_action_base('save', p_id, p_data);
    IF q.id IS NOT NULL AND (q.lines, q.vat_rate, q.insurance) IS DISTINCT FROM (SELECT (n.lines, n.vat_rate, n.insurance) FROM public.quotes n WHERE n.id = q.id) THEN
      SELECT * INTO v_new FROM public.quotes WHERE id = q.id;
      INSERT INTO public.events(case_id, actor_id, title) VALUES (q.case_id, auth.uid(), 'Devis ' || q.number || ' modifié · ' || replace(to_char(public.document_ttc(v_new.lines, v_new.vat_rate), 'FM999999990.00'), '.', ',') || ' € TTC');
      -- Les interventions déjà préparées suivent leur ligne ; une ligne supprimée laisse un travail sans accord.
      SELECT jsonb_agg(to_jsonb(k) ORDER BY k.line) INTO v_lines FROM public.task_quote_lines k WHERE k.quote_id = q.id;
      DELETE FROM public.task_quote_lines WHERE quote_id = q.id;
      FOR l IN SELECT * FROM jsonb_populate_recordset(NULL::public.task_quote_lines, coalesce(v_lines, '[]')) ORDER BY line LOOP
        SELECT n - 1 INTO v_line FROM jsonb_array_elements(v_new.lines) WITH ORDINALITY e(v, n)
          WHERE e.v->>'kind' IS NOT DISTINCT FROM q.lines->l.line->>'kind' AND e.v->>'label' IS NOT DISTINCT FROM q.lines->l.line->>'label' AND NOT (n - 1)::integer = ANY(v_used)
          ORDER BY abs(n - 1 - l.line) LIMIT 1;
        IF v_line IS NULL THEN UPDATE public.tasks SET needs_quote = true WHERE id = l.task_id AND NOT EXISTS(SELECT 1 FROM public.task_quote_lines k WHERE k.task_id = tasks.id);
        ELSE v_used := v_used || v_line; INSERT INTO public.task_quote_lines(quote_id, line, task_id, created_by) VALUES (q.id, v_line, l.task_id, l.created_by); END IF;
      END LOOP;
    END IF;
    RETURN result;
  END IF;

  IF p_action = 'external' THEN
    -- Devis fait dans un autre logiciel : il devient un devis accepté du dossier, avec son justificatif.
    SELECT * INTO c FROM public.cases WHERE id = (p_data->>'case_id')::uuid FOR UPDATE;
    IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
    IF c.returned_at IS NOT NULL OR c.closed_at IS NOT NULL THEN RAISE EXCEPTION 'Ce dossier est clos'; END IF;
    v_ref := left(btrim(coalesce(p_data->>'reference', '')), 80);
    IF v_ref = '' THEN RAISE EXCEPTION 'Renseignez la référence du devis'; END IF;
    IF coalesce(p_data->>'amount', '') !~ '^\d{1,7}([.,]\d{1,2})?$' OR replace(p_data->>'amount', ',', '.')::numeric <= 0 THEN RAISE EXCEPTION 'Renseignez le montant hors taxes du devis'; END IF;
    INSERT INTO public.quotes(case_id, customer_name, vehicle, lines, vat_rate, created_by, kind, external_reference)
      VALUES (c.id, c.client_name, c.brand || ' ' || c.model || ' · ' || c.plate, jsonb_build_array(jsonb_build_object('kind', 'Autre', 'label', 'Devis externe ' || v_ref, 'qty', 1, 'unit_price', replace(p_data->>'amount', ',', '.')::numeric, 'vat_rate', 20)), 20, auth.uid(),
        CASE WHEN c.reception_origin <> '' AND public.quote_state_of(c.id) = 'accepte' THEN 'complementaire' ELSE 'initial' END, v_ref) RETURNING id INTO result;
    INSERT INTO public.events(case_id, actor_id, title) SELECT c.id, auth.uid(), 'Devis externe ' || v_ref || ' repris · ' || number FROM public.quotes WHERE id = result;
    RETURN public.quote_action('accept', result, p_data);
  END IF;

  SELECT * INTO q FROM public.quotes WHERE id = p_id FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'Devis introuvable'; END IF;
  SELECT * INTO c FROM public.cases WHERE id = q.case_id;
  v_label := CASE q.kind WHEN 'complementaire' THEN 'Devis complémentaire ' ELSE 'Devis ' END || q.number;

  IF p_action = 'accept' THEN
    IF q.status NOT IN ('Brouillon', 'Envoyé') THEN RAISE EXCEPTION 'Ce devis ne peut plus recevoir d''accord'; END IF;
    IF c.returned_at IS NOT NULL OR c.closed_at IS NOT NULL THEN RAISE EXCEPTION 'Ce dossier est clos'; END IF;
    IF coalesce(p_data->>'method', '') NOT IN ('Signature', 'E-mail', 'Courrier') THEN RAISE EXCEPTION 'Mode d''acceptation invalide : l’accord doit être écrit ou signé'; END IF;
    v_name := left(btrim(coalesce(nullif(btrim(p_data->>'name'), ''), q.customer_name)), 200);
    BEGIN v_at := coalesce(nullif(p_data->>'accepted_at', '')::timestamptz, now()); EXCEPTION WHEN others THEN RAISE EXCEPTION 'Date d’accord invalide'; END;
    IF v_at > now() + interval '5 minutes' THEN RAISE EXCEPTION 'La date de l’accord est dans le futur'; END IF;
    IF (v_at AT TIME ZONE 'Europe/Paris')::date < (q.created_at AT TIME ZONE 'Europe/Paris')::date AND q.external_reference = '' THEN RAISE EXCEPTION 'L’accord ne peut pas précéder le devis'; END IF;
    v_proof := btrim(coalesce(p_data->>'proof_path', ''));
    IF v_proof = '' THEN RAISE EXCEPTION 'Joignez le justificatif de l’accord : devis signé, e-mail ou courrier du client'; END IF;
    IF v_proof NOT LIKE q.case_id || '/accord-%' OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id = 'dossiers' AND name = v_proof) THEN RAISE EXCEPTION 'Justificatif introuvable'; END IF;
    v_amount := public.document_ttc(q.lines, q.vat_rate);
    UPDATE public.quotes SET status = 'Accepté', accepted_at = v_at, accepted_recorded_at = now(), accepted_method = p_data->>'method', accepted_by = auth.uid(), accepted_name = v_name, accepted_amount = v_amount, accepted_proof_path = v_proof WHERE id = q.id;
    INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), v_label || ' accepté par ' || v_name || ' · ' || (p_data->>'method') || ' · ' || replace(to_char(v_amount, 'FM999999990.00'), '.', ',') || ' € TTC');
    IF q.kind = 'initial' THEN
      PERFORM public.sync_case_quote(c.id);
      PERFORM public.notify_leads(c.id, NULL, 'info', v_label || ' accepté · réception à ' || CASE WHEN c.reception_at IS NULL THEN 'planifier' ELSE 'confirmer' END || ' · ' || c.plate);
    ELSE PERFORM public.notify_leads(c.id, NULL, 'info', v_label || ' accepté · travaux supplémentaires autorisés · ' || c.plate); END IF;
    RETURN q.id;
  END IF;

  IF p_action IN ('refuse', 'cancel') THEN
    IF p_action = 'refuse' AND q.status NOT IN ('Brouillon', 'Envoyé') THEN RAISE EXCEPTION 'Ce devis ne peut plus être refusé'; END IF;
    IF p_action = 'cancel' THEN
      IF q.status NOT IN ('Brouillon', 'Envoyé', 'Accepté') THEN RAISE EXCEPTION 'Ce devis ne peut plus être annulé'; END IF;
      IF length(v_reason) < 3 THEN RAISE EXCEPTION 'Indiquez le motif de l’annulation'; END IF;
      IF EXISTS(SELECT 1 FROM public.invoice_drafts WHERE quote_id = q.id) THEN RAISE EXCEPTION 'Supprimez d’abord la facture brouillon issue de ce devis'; END IF;
      IF EXISTS(SELECT 1 FROM public.task_quote_lines k JOIN public.tasks t ON t.id = k.task_id WHERE k.quote_id = q.id AND t.status IN ('En cours de réparation', 'Terminée')) THEN RAISE EXCEPTION 'Des travaux de ce devis sont déjà commencés'; END IF;
    END IF;
    UPDATE public.quotes SET status = CASE p_action WHEN 'refuse' THEN 'Refusé' ELSE 'Annulé' END, closed_reason = v_reason, closed_by = auth.uid(), closed_at = now() WHERE id = q.id;
    INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), v_label || CASE p_action WHEN 'refuse' THEN ' refusé par le client' ELSE ' annulé' END || coalesce(' · ' || nullif(left(v_reason, 500), ''), ''));
    FOR x IN SELECT DISTINCT k.task_id FROM public.task_quote_lines k WHERE k.quote_id = q.id AND NOT EXISTS(SELECT 1 FROM public.task_quote_lines o WHERE o.task_id = k.task_id AND o.quote_id <> q.id) LOOP
      IF NOT public.remove_unstarted_task(x, v_label || CASE p_action WHEN 'refuse' THEN ' refusé' ELSE ' annulé' END) THEN UPDATE public.tasks SET needs_quote = true WHERE id = x; END IF;
    END LOOP;
    DELETE FROM public.task_quote_lines WHERE quote_id = q.id;
    IF q.kind = 'initial' THEN PERFORM public.sync_case_quote(c.id); END IF;
    PERFORM public.notify_leads(c.id, NULL, 'info', v_label || CASE p_action WHEN 'refuse' THEN ' refusé' ELSE ' annulé' END || ' · ' || c.plate);
    RETURN q.id;
  END IF;

  IF p_action = 'revise' THEN
    IF q.status = 'Facturé' THEN RAISE EXCEPTION 'Ce devis est facturé'; END IF;
    IF q.status = 'Remplacé' OR EXISTS(SELECT 1 FROM public.quotes WHERE previous_id = q.id) THEN RAISE EXCEPTION 'Une version plus récente de ce devis existe déjà'; END IF;
    IF c.returned_at IS NOT NULL OR c.closed_at IS NOT NULL THEN RAISE EXCEPTION 'Ce dossier est clos'; END IF;
    IF c.reception_origin <> '' AND q.kind = 'initial' AND public.quote_state_of(c.id) = 'accepte' THEN RAISE EXCEPTION 'Le véhicule est réceptionné sur ce devis : préparez un devis complémentaire'; END IF;
    IF EXISTS(SELECT 1 FROM public.invoice_drafts WHERE quote_id = q.id) THEN RAISE EXCEPTION 'Supprimez d’abord la facture brouillon issue de ce devis'; END IF;
    IF EXISTS(SELECT 1 FROM public.task_quote_lines k JOIN public.tasks t ON t.id = k.task_id WHERE k.quote_id = q.id AND t.status IN ('En cours de réparation', 'Terminée')) THEN RAISE EXCEPTION 'Des travaux de ce devis sont déjà commencés : préparez un devis complémentaire'; END IF;
    IF q.status IN ('Brouillon', 'Envoyé', 'Accepté') THEN UPDATE public.quotes SET status = 'Remplacé', closed_reason = v_reason, closed_by = auth.uid(), closed_at = now() WHERE id = q.id; END IF;
    INSERT INTO public.quotes(number, case_id, customer_name, customer_email, customer_address, vehicle, lines, vat_rate, created_by, insurance, template, kind, version, previous_id, external_reference)
      VALUES (regexp_replace(q.number, '-V\d+$', '') || '-V' || (q.version + 1), q.case_id, q.customer_name, q.customer_email, q.customer_address, q.vehicle, q.lines, q.vat_rate, auth.uid(), q.insurance, q.template, q.kind, q.version + 1, q.id, q.external_reference) RETURNING * INTO v_new;
    UPDATE public.task_quote_lines SET quote_id = v_new.id WHERE quote_id = q.id;
    INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), v_label || ' · nouvelle version ' || v_new.number || CASE WHEN q.status = 'Accepté' THEN ' · nouvel accord du client nécessaire' ELSE '' END || coalesce(' · ' || nullif(left(v_reason, 500), ''), ''));
    IF q.kind = 'initial' THEN PERFORM public.sync_case_quote(c.id); END IF;
    RETURN v_new.id;
  END IF;
  RETURN public.quote_action_base(p_action, p_id, p_data);
END $$;

-- L'ancienne validation d'un dossier sans devis disparaît : elle contournait la règle.
SELECT pg_temp.patch('public.case_action(text,uuid,jsonb)', 'IF length(trim(coalesce(p_data->>''reference'','''')))=0 OR', 'RAISE EXCEPTION ''Enregistrez le devis dans le dossier, puis l’accord du client avec son justificatif'';
  IF length(trim(coalesce(p_data->>''reference'','''')))=0 OR');
SELECT pg_temp.patch('public.case_action(text,uuid,jsonb)', 'AND NOT public.reception_ok(c.id) THEN RAISE EXCEPTION ''Faites d’abord signer l’état des lieux d’entrée''; END IF;', 'AND public.start_refusal(c.id, t.id, t.needs_quote) IS NOT NULL THEN RAISE EXCEPTION ''%'', public.start_refusal(c.id, t.id, t.needs_quote); END IF;');
SELECT pg_temp.patch('public.case_action(text,uuid,jsonb)', '''Véhicule enregistré à l’accueil''', '''Dossier créé · véhicule attendu''');
SELECT pg_temp.patch('public.case_action(text,uuid,jsonb)', ' WHEN ''return'' THEN
', ' WHEN ''return'' THEN
  IF c.reception_origin='''' THEN RAISE EXCEPTION ''Ce véhicule n’a pas été réceptionné : classez le dossier sans suite''; END IF;
');

SELECT pg_temp.patch('public.claim_quote_send(uuid)', 'IF q.status=''Refusé'' THEN RAISE EXCEPTION ''Un devis refusé ne peut pas être envoyé''; END IF;', 'IF q.status IN (''Refusé'',''Annulé'',''Remplacé'') THEN RAISE EXCEPTION ''Un devis refusé, annulé ou remplacé ne peut pas être envoyé''; END IF;
  IF q.status IN (''Brouillon'',''Envoyé'') AND public.quote_valid_until(q) < (now() AT TIME ZONE ''Europe/Paris'')::date THEN RAISE EXCEPTION ''Ce devis a dépassé ses 30 jours de validité : préparez une nouvelle version''; END IF;');
-- « accepté par Brevo » se lisait comme un accord du client.
SELECT pg_temp.patch('public.finish_quote_send(uuid,uuid,text,text,text)', '''Devis ''||q.number||'' accepté par Brevo pour ''||q.customer_email', '''Devis ''||q.number||'' envoyé par e-mail · accord du client attendu''');

CREATE OR REPLACE FUNCTION public.quote_declined(p_case uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(SELECT 1 FROM public.cases WHERE id = p_case AND quote_validated_at IS NULL)
    AND EXISTS(SELECT 1 FROM public.quotes WHERE case_id = p_case AND status = 'Refusé')
    AND NOT EXISTS(SELECT 1 FROM public.quotes WHERE case_id = p_case AND status NOT IN ('Refusé', 'Annulé', 'Remplacé'))
$$;

-- 7. Réception : la signature de l'état des lieux d'entrée est l'entrée du véhicule.
SELECT pg_temp.patch('public.start_inspection(uuid,text)', 'IF c.returned_at IS NOT NULL THEN RAISE EXCEPTION ''Ce véhicule est déjà restitué''; END IF;', 'IF c.returned_at IS NOT NULL THEN RAISE EXCEPTION ''Ce véhicule est déjà restitué''; END IF;
    IF c.reception_origin = '''' THEN PERFORM public.assert_reception(c.id); END IF;');
SELECT pg_temp.patch('public.sign_inspection(uuid,integer,uuid[],jsonb,jsonb)', 'v_consent text; v_at timestamptz := now();', 'v_consent text; v_at timestamptz := now(); v_quote uuid;');
SELECT pg_temp.patch('public.sign_inspection(uuid,integer,uuid[],jsonb,jsonb)', '  d := i.data;
', '  d := i.data;
  IF i.kind = ''reception'' AND c.reception_origin = '''' THEN v_quote := public.assert_reception(c.id); END IF;
');
SELECT pg_temp.patch('public.sign_inspection(uuid,integer,uuid[],jsonb,jsonb)', '    UPDATE public.cases SET mileage = km WHERE id = c.id AND mileage IS DISTINCT FROM km;', '    UPDATE public.cases SET mileage = km WHERE id = c.id AND mileage IS DISTINCT FROM km;
    IF v_quote IS NOT NULL THEN
      UPDATE public.cases SET reception_origin = ''devis'', received_at = v_at, received_by = auth.uid(), reception_quote_id = v_quote, reception_inspection_id = i.id WHERE id = c.id;
      INSERT INTO public.events(case_id, actor_id, title) SELECT c.id, auth.uid(), ''Véhicule réceptionné · devis '' || number || '' accepté'' FROM public.quotes WHERE id = v_quote;
    END IF;');
SELECT pg_temp.patch('public.send_to_workshop(uuid)', '''Véhicule à prendre en charge · ''', '''Véhicule réceptionné, à prendre en charge · ''');
CREATE OR REPLACE FUNCTION public.waive_reception(p_case uuid, p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_lead() THEN RAISE EXCEPTION 'La dérogation est réservée au chef d’atelier et à l’administrateur'; END IF;
  RAISE EXCEPTION 'Aucune dérogation : la réception demande un devis accepté et l’état des lieux d’entrée signé';
END $$;
SELECT pg_temp.patch('public.authorize_return(uuid,text)', '  IF v_reason = '''' THEN', '  IF c.reception_origin = '''' THEN RAISE EXCEPTION ''Ce véhicule n’a pas été réceptionné : classez le dossier sans suite''; END IF;
  IF v_reason = '''' THEN');

/* Rendez-vous : estimation toujours possible ; réception provisoire avant l'accord, confirmée seulement après. */
CREATE FUNCTION public.plan_visit(p_case uuid, p_kind text, p_at timestamptz, p_confirm boolean DEFAULT false) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.cases; v_when text := to_char(p_at AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY à HH24:MI');
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_supervisor() THEN RAISE EXCEPTION 'Réservé à l’accueil et à l’encadrement'; END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('estimation', 'reception') THEN RAISE EXCEPTION 'Type de rendez-vous inconnu'; END IF;
  SELECT * INTO c FROM public.cases WHERE id = p_case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF c.returned_at IS NOT NULL OR c.closed_at IS NOT NULL THEN RAISE EXCEPTION 'Ce dossier est clos'; END IF;
  IF p_at IS NOT NULL AND p_at NOT BETWEEN now() - interval '1 day' AND now() + interval '2 years' THEN RAISE EXCEPTION 'Date de rendez-vous invalide'; END IF;
  IF p_kind = 'estimation' THEN
    IF c.estimate_at IS NOT DISTINCT FROM p_at THEN RETURN; END IF;
    UPDATE public.cases SET estimate_at = p_at WHERE id = c.id;
    INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), CASE WHEN p_at IS NULL THEN 'Rendez-vous d’estimation annulé' ELSE 'Rendez-vous d’estimation le ' || v_when END);
    RETURN;
  END IF;
  IF c.reception_origin <> '' THEN RAISE EXCEPTION 'Ce véhicule est déjà réceptionné pour ce dossier'; END IF;
  IF coalesce(p_confirm, false) THEN
    IF p_at IS NULL THEN RAISE EXCEPTION 'Indiquez la date de la réception'; END IF;
    PERFORM public.assert_reception(c.id);
  END IF;
  IF c.reception_at IS NOT DISTINCT FROM p_at AND (c.reception_confirmed_at IS NOT NULL) = coalesce(p_confirm, false) THEN RETURN; END IF;
  UPDATE public.cases SET reception_at = p_at, reception_confirmed_at = CASE WHEN p_confirm THEN now() END WHERE id = c.id;
  INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), CASE WHEN p_at IS NULL THEN 'Rendez-vous de réception annulé' WHEN p_confirm THEN 'Réception confirmée le ' || v_when ELSE 'Créneau de réception provisoire le ' || v_when END);
  IF p_confirm THEN PERFORM public.notify_leads(c.id, NULL, 'info', 'Réception planifiée le ' || to_char(p_at AT TIME ZONE 'Europe/Paris', 'DD/MM à HH24:MI') || ' · ' || c.plate || ' · ' || c.brand || ' ' || c.model); END IF;
END $$;

-- 8. Dossier sans suite : un véhicule jamais entré n'est ni rendu ni oublié dans les listes.
SELECT pg_temp.patch('public.close_case(uuid,text)', 'IF c.returned_at IS NULL THEN RAISE EXCEPTION ''Le véhicule n’est pas encore restitué''; END IF;', 'IF c.returned_at IS NULL AND c.reception_origin <> '''' THEN RAISE EXCEPTION ''Le véhicule n’est pas encore restitué''; END IF;
  IF c.reception_origin = '''' THEN
    IF public.quote_state_of(c.id) = ''accepte'' THEN RAISE EXCEPTION ''Annulez d’abord le devis accepté''; END IF;
    IF length(v_note) < 5 THEN RAISE EXCEPTION ''Indiquez pourquoi le dossier est classé sans suite''; END IF;
  END IF;');
SELECT pg_temp.patch('public.close_case(uuid,text)', '''Dossier clôturé'' ||', 'CASE WHEN c.reception_origin = '''' THEN ''Dossier classé sans suite'' ELSE ''Dossier clôturé'' END ||');
SELECT pg_temp.patch('public.receive_vehicle(jsonb)', 'SELECT * INTO o FROM public.cases WHERE returned_at IS NULL AND', 'SELECT * INTO o FROM public.cases WHERE returned_at IS NULL AND closed_at IS NULL AND');
SELECT pg_temp.patch('public.receive_vehicle(jsonb)', '''Changement de propriétaire à la réception · ''', '''Changement de propriétaire · ''');
SELECT pg_temp.patch('public.create_vehicle_case(uuid,jsonb)', '''Nouvelle entrée à l’atelier''', '''Nouveau dossier ouvert''');

-- 9. Travaux supplémentaires : préparés sur un devis complémentaire, commencés après son accord.
SELECT pg_temp.patch('public.plan_quote_work(uuid,jsonb)', 'q.status IN (''Accepté'', ''Facturé'')', '(q.status IN (''Accepté'', ''Facturé'') OR (q.kind = ''complementaire'' AND q.status IN (''Brouillon'', ''Envoyé'')))');
SELECT pg_temp.patch('public.plan_quote_work(uuid,jsonb)', '      BEGIN
        INSERT INTO public.task_quote_lines', '      IF EXISTS(SELECT 1 FROM public.quotes q WHERE q.id = (ln->>''quote_id'')::uuid AND q.status NOT IN (''Accepté'', ''Facturé''))
         AND EXISTS(SELECT 1 FROM public.tasks t WHERE t.id = v_task AND nullif(item->>''task_id'', '''') IS NOT NULL AND NOT t.needs_quote) THEN
        RAISE EXCEPTION ''Travaux non acceptés : créez une intervention distincte pour ne pas arrêter les travaux déjà autorisés''; END IF;
      UPDATE public.tasks SET needs_quote = false WHERE id = v_task AND needs_quote;
      BEGIN
        INSERT INTO public.task_quote_lines');
SELECT pg_temp.patch('public.quote_work(uuid)', 'AND q.status IN (''Accepté'', ''Facturé'')', 'AND (q.status IN (''Accepté'', ''Facturé'') OR (q.kind = ''complementaire'' AND q.status IN (''Brouillon'', ''Envoyé'')))');
SELECT pg_temp.patch('public.quote_work(uuid)', '''number'', q.number,', '''number'', q.number, ''accepted'', q.status IN (''Accepté'', ''Facturé''),');
SELECT pg_temp.patch('public.save_task(uuid,uuid,jsonb)', 'c.quote_validated_at IS NULL) RETURNING * INTO t;', 'c.quote_validated_at IS NULL) RETURNING * INTO t;
    IF p_data->>''needs_quote'' = ''true'' AND c.reception_origin <> '''' THEN
      UPDATE public.tasks SET needs_quote = true WHERE id = t.id;
      PERFORM public.notify_leads(c.id, t.id, ''info'', ''Travail supplémentaire à chiffrer · '' || t.title || '' · '' || c.plate);
    END IF;');

-- 10. Listes, livraison et alertes.
DO $do$
DECLARE src text := pg_get_functiondef('public.search_cases(text,text,text,uuid,date,integer,integer)'::regprocedure); a integer; b integer;
BEGIN
  a := position('CASE WHEN c.returned_at IS NOT NULL THEN ''Restitué''' IN src); b := position('AS computed_status' IN src);
  IF a = 0 OR b < a THEN RAISE EXCEPTION 'search_cases : passage introuvable'; END IF;
  EXECUTE left(src, a - 1) || 'public.case_status(c) ' || substr(src, b);
END $do$;
SELECT pg_temp.patch('public.search_cases(text,text,text,uuid,date,integer,integer)', 'AS computed_status
', 'AS computed_status, public.quote_state_of(c.id) AS quote_state
');
SELECT pg_temp.patch('public.search_cases(text,text,text,uuid,date,integer,integer)', 'jsonb_agg(to_jsonb(t) ORDER BY', 'jsonb_agg(to_jsonb(t) || jsonb_build_object(''quote_hold'', public.quote_hold(t)) ORDER BY');
SELECT pg_temp.patch('public.search_cases(text,text,text,uuid,date,integer,integer)', 'OR v.computed_status=p_status)', 'OR v.computed_status=p_status OR (p_status=''Présents à l’atelier'' AND v.reception_origin<>'''' AND v.returned_at IS NULL))');
SELECT pg_temp.patch('public.search_cases(text,text,text,uuid,date,integer,integer)', '''active'',count(*) FILTER(WHERE returned_at IS NULL)', '''active'',count(*) FILTER(WHERE returned_at IS NULL AND reception_origin<>'''')');
SELECT pg_temp.patch('public.delivery_board()', 'WHEN c.return_override_at IS NOT NULL OR', 'WHEN c.reception_origin = '''' THEN NULL WHEN c.return_override_at IS NOT NULL OR');
SELECT pg_temp.patch('public.workshop_pulse()', 'WHERE c.returned_at IS NULL AND k.status', 'WHERE c.returned_at IS NULL AND c.reception_origin <> '''' AND k.status');
SELECT pg_temp.patch('public.workshop_pulse()', '  RETURN jsonb_build_object(', '  FOR t IN SELECT q.id, q.case_id, q.number, c.plate FROM public.quotes q JOIN public.cases c ON c.id = q.case_id
    WHERE q.status = ''Envoyé'' AND NOT q.expiry_notified AND public.quote_valid_until(q) < (now() AT TIME ZONE ''Europe/Paris'')::date AND c.returned_at IS NULL AND c.closed_at IS NULL FOR UPDATE OF q SKIP LOCKED LOOP
    UPDATE public.quotes SET expiry_notified = true WHERE id = t.id;
    INSERT INTO public.events(case_id, title) VALUES (t.case_id, ''Devis '' || t.number || '' expiré sans réponse du client'');
    INSERT INTO public.notifications(case_id, kind, title) VALUES (t.case_id, ''info'', ''Devis '' || t.number || '' expiré · '' || t.plate);
  END LOOP;
  RETURN jsonb_build_object(');
SELECT pg_temp.patch('public.case_facts(uuid[])', '    ''quote'', (SELECT', '    ''gate'', (SELECT jsonb_build_object(''allowed'', g->''allowed'', ''code'', g->''code'', ''message'', g->''message'') FROM public.reception_check(c.id) g),
    ''current'', CASE WHEN public.is_supervisor() THEN (SELECT jsonb_build_object(''id'', q.id, ''number'', q.number, ''status'', q.status, ''state'', public.quote_state_of(c.id), ''version'', q.version, ''valid_until'', public.quote_valid_until(q),
        ''accepted_at'', q.accepted_at, ''accepted_name'', q.accepted_name, ''proof'', q.accepted_proof_path <> '''', ''amount'', CASE WHEN public.is_office() THEN public.document_ttc(q.lines, q.vat_rate) END)
      FROM public.current_quote(c.id) q WHERE q.id IS NOT NULL) END,
    ''extra'', (SELECT count(*) FROM public.quotes q WHERE q.case_id = c.id AND q.kind = ''complementaire'' AND q.status IN (''Brouillon'', ''Envoyé'')),
    ''quote'', (SELECT');
SELECT pg_temp.patch('public.case_facts(uuid[])', 'ARRAY[''Envoyé'', ''Brouillon'', ''Accepté'', ''Facturé'', ''Refusé'']', 'ARRAY[''Envoyé'', ''Brouillon'', ''Accepté'', ''Facturé'', ''Refusé'', ''Annulé'', ''Remplacé'']');

REVOKE ALL ON FUNCTION public.quote_action_base(text,uuid,jsonb), public.quote_action(text,uuid,jsonb), public.quote_valid_until(public.quotes), public.current_quote(uuid), public.quote_state_of(uuid), public.quote_state(public.cases), public.quote_hold(public.tasks), public.case_status(public.cases),
  public.reception_check(uuid), public.assert_reception(uuid), public.reception_gate(uuid), public.guard_case_reception(), public.guard_quote(), public.guard_task_start(), public.guard_task_time(), public.start_refusal(uuid,uuid,boolean),
  public.sync_case_quote(uuid), public.remove_unstarted_task(uuid,text), public.drop_extra_task(uuid,text), public.plan_visit(uuid,text,timestamptz,boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.quote_action(text,uuid,jsonb), public.quote_state(public.cases), public.reception_gate(uuid), public.drop_extra_task(uuid,text), public.plan_visit(uuid,text,timestamptz,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.quote_hold(public.tasks) TO authenticated;
