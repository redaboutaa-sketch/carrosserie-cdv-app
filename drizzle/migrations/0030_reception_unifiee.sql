-- Réception unifiée : un dossier est toujours relié à un véhicule et à un client, les doublons sont signalés,
-- l'état des lieux d'entrée précède les travaux (dérogation motivée possible), et le dossier est transmis à l'atelier.
-- Ajouts uniquement.
CREATE FUNCTION pg_temp.patch(f regprocedure, old text, new text, n integer DEFAULT 1) RETURNS void LANGUAGE plpgsql AS $$
DECLARE src text := pg_get_functiondef(f); found integer := (length(src) - length(replace(src, old, ''))) / length(old);
BEGIN
  IF found <> n THEN RAISE EXCEPTION '% : passage trouvé % fois au lieu de % : %', f, found, n, left(old, 80); END IF;
  EXECUTE replace(src, old, new);
END $$;

ALTER TABLE public.cases
  /* Travaux possibles sans état des lieux d'entrée signé : motif obligatoire. */
  ADD COLUMN reception_waived_at timestamptz,
  ADD COLUMN reception_waived_by uuid,
  ADD COLUMN reception_waiver_reason text NOT NULL DEFAULT '' CHECK (length(reception_waiver_reason) <= 1000),
  ADD COLUMN sent_to_workshop_at timestamptz,
  ADD COLUMN sent_to_workshop_by uuid;
-- Dossiers ouverts avant cette règle : les travaux en cours ne sont pas interrompus.
UPDATE public.cases c SET sent_to_workshop_at = c.created_at;
UPDATE public.cases c SET reception_waived_at = now(), reception_waiver_reason = 'Dossier ouvert avant que l’état des lieux d’entrée soit obligatoire'
  WHERE c.returned_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.inspections i WHERE i.case_id = c.id AND i.kind = 'reception' AND i.status = 'signe');

CREATE FUNCTION public.reception_ok(p_case uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS(SELECT 1 FROM public.cases WHERE id = p_case AND reception_waived_at IS NOT NULL)
    OR EXISTS(SELECT 1 FROM public.inspections WHERE case_id = p_case AND kind = 'reception' AND status = 'signe')
$$;

CREATE FUNCTION public.waive_reception(p_case uuid, p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.cases; v_reason text := left(btrim(coalesce(p_reason, '')), 1000);
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_lead() THEN RAISE EXCEPTION 'La dérogation est réservée au chef d’atelier et à l’administrateur'; END IF;
  SELECT * INTO c FROM public.cases WHERE id = p_case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF c.returned_at IS NOT NULL THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
  IF public.reception_ok(c.id) THEN RAISE EXCEPTION 'L’état des lieux d’entrée est déjà signé ou dispensé'; END IF;
  IF length(v_reason) < 5 THEN RAISE EXCEPTION 'Indiquez le motif'; END IF;
  UPDATE public.cases SET reception_waived_at = now(), reception_waived_by = auth.uid(), reception_waiver_reason = v_reason WHERE id = c.id;
  INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), 'Travaux autorisés sans état des lieux d’entrée · ' || left(v_reason, 500));
END $$;

/* Fin de la réception : l'atelier est prévenu une seule fois. */
CREATE FUNCTION public.send_to_workshop(p_case uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.cases;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_supervisor() THEN RAISE EXCEPTION 'Réservé à l’accueil et à l’encadrement'; END IF;
  SELECT * INTO c FROM public.cases WHERE id = p_case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF c.returned_at IS NOT NULL THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
  IF c.sent_to_workshop_at IS NOT NULL THEN RETURN; END IF;
  IF NOT public.reception_ok(c.id) THEN RAISE EXCEPTION 'Faites d’abord signer l’état des lieux d’entrée'; END IF;
  UPDATE public.cases SET sent_to_workshop_at = now(), sent_to_workshop_by = auth.uid() WHERE id = c.id;
  INSERT INTO public.events(case_id, actor_id, title) VALUES (c.id, auth.uid(), 'Véhicule transmis à l’atelier');
  PERFORM public.notify_leads(c.id, NULL, 'info', 'Véhicule à prendre en charge · ' || c.plate || ' · ' || c.brand || ' ' || c.model || coalesce(' · ' || nullif(left(c.reason, 200), ''), ''));
END $$;

/* Client, véhicule et dossier en une seule opération : tout est enregistré, ou rien. */
CREATE FUNCTION public.receive_vehicle(p_data jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k text := regexp_replace(upper(coalesce(p_data->>'plate', '')), '[^A-Z0-9]', '', 'g'); v public.vehicles; v_customer uuid := nullif(p_data->>'customer_id', '')::uuid; o public.cases;
  km integer; result uuid; v_dup text := left(btrim(coalesce(p_data->>'duplicate_reason', '')), 500); car jsonb := coalesce(p_data->'vehicle', '{}');
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_supervisor() THEN RAISE EXCEPTION 'Réservé à l’accueil et à l’encadrement'; END IF;
  IF k = '' THEN RAISE EXCEPTION 'Renseignez l’immatriculation'; END IF;
  IF length(btrim(coalesce(p_data->>'reason', ''))) < 3 THEN RAISE EXCEPTION 'Renseignez le motif de la visite'; END IF;
  -- Deux réceptions simultanées de la même plaque se suivent : la seconde voit le dossier de la première.
  PERFORM pg_advisory_xact_lock(hashtext('reception:' || k));
  SELECT * INTO o FROM public.cases WHERE returned_at IS NULL AND regexp_replace(upper(plate), '[^A-Z0-9]', '', 'g') = k ORDER BY created_at DESC LIMIT 1;
  IF o.id IS NOT NULL AND length(v_dup) < 5 THEN RAISE EXCEPTION 'Un dossier est déjà ouvert pour ce véhicule (n° %) : ouvrez-le, ou indiquez pourquoi en créer un second', o.number; END IF;
  SELECT * INTO v FROM public.vehicles WHERE plate_key = k FOR UPDATE;
  IF v_customer IS NULL THEN
    IF v.id IS NOT NULL AND jsonb_typeof(p_data->'customer') IS DISTINCT FROM 'object' THEN v_customer := v.customer_id;
    ELSE
      IF length(btrim(coalesce(p_data->'customer'->>'name', ''))) = 0 THEN RAISE EXCEPTION 'Renseignez le nom du client'; END IF;
      v_customer := public.save_customer(p_data->'customer');
    END IF;
  ELSIF NOT EXISTS(SELECT 1 FROM public.customers WHERE id = v_customer) THEN RAISE EXCEPTION 'Client introuvable'; END IF;
  IF coalesce(p_data->>'mileage', '') !~ '^\d{0,7}$' THEN RAISE EXCEPTION 'Kilométrage invalide'; END IF;
  km := nullif(p_data->>'mileage', '')::integer;
  IF v.id IS NULL THEN
    IF length(btrim(coalesce(car->>'brand', ''))) = 0 OR length(btrim(coalesce(car->>'model', ''))) = 0 THEN RAISE EXCEPTION 'Renseignez la marque et le modèle'; END IF;
    v.id := public.save_vehicle(jsonb_build_object('customer_id', v_customer, 'plate', p_data->>'plate', 'brand', car->>'brand', 'model', car->>'model', 'vin', coalesce(car->>'vin', ''), 'mileage', coalesce(km, 0)));
  ELSIF v.customer_id <> v_customer THEN
    -- Le changement de propriétaire doit être demandé, jamais deviné.
    IF (p_data->>'change_owner') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Ce véhicule appartient à un autre client : confirmez le changement de propriétaire'; END IF;
    UPDATE public.vehicles SET customer_id = v_customer, mileage = greatest(mileage, coalesce(km, 0)), updated_at = now() WHERE id = v.id;
    INSERT INTO public.registry_events(customer_id, vehicle_id, actor_id, title) VALUES (v_customer, v.id, auth.uid(), 'Changement de propriétaire à la réception · ' || v.plate);
  ELSIF km > v.mileage THEN UPDATE public.vehicles SET mileage = km, updated_at = now() WHERE id = v.id; END IF;
  result := public.create_vehicle_case(v.id, jsonb_build_object('reason', btrim(p_data->>'reason'), 'notes', coalesce(p_data->>'notes', '')));
  IF nullif(p_data->>'expected_return_date', '') IS NOT NULL THEN PERFORM public.save_case_followup(result, jsonb_build_object('expected_return_date', p_data->>'expected_return_date')); END IF;
  IF o.id IS NOT NULL THEN INSERT INTO public.events(case_id, actor_id, title) VALUES (result, auth.uid(), 'Second dossier ouvert pour ce véhicule · dossier n° ' || o.number || ' en cours · ' || v_dup); END IF;
  RETURN result;
END $$;

-- Plus aucun dossier sans véhicule ni client : la plaque doit correspondre à une fiche.
SELECT pg_temp.patch('public.case_action(text,uuid,jsonb)', 'INSERT INTO public.cases(plate,brand,', 'IF NOT EXISTS(SELECT 1 FROM public.vehicles WHERE plate_key=regexp_replace(upper(coalesce(p_data->>''plate'','''')),''[^A-Z0-9]'','''',''g'')) THEN RAISE EXCEPTION ''Passez par la Réception : le dossier doit être relié à un véhicule et à un client''; END IF;
 INSERT INTO public.cases(vehicle_id,plate,brand,');
SELECT pg_temp.patch('public.case_action(text,uuid,jsonb)', 'VALUES(upper(trim(p_data->>''plate'')),', 'VALUES((SELECT id FROM public.vehicles WHERE plate_key=regexp_replace(upper(p_data->>''plate''),''[^A-Z0-9]'','''',''g'')),upper(trim(p_data->>''plate'')),');
-- Aucun travail ne démarre ni ne se termine sans état des lieux d'entrée, sauf dérogation.
SELECT pg_temp.patch('public.case_action(text,uuid,jsonb)', 'PERFORM public.assert_work_allowed(c.id, t.category);', 'PERFORM public.assert_work_allowed(c.id, t.category);
  IF p_data->>''status'' IN (''En cours de réparation'',''Terminée'') AND t.status IS DISTINCT FROM p_data->>''status'' AND NOT public.reception_ok(c.id) THEN RAISE EXCEPTION ''Faites d’abord signer l’état des lieux d’entrée''; END IF;');

REVOKE ALL ON FUNCTION public.reception_ok(uuid), public.waive_reception(uuid,text), public.send_to_workshop(uuid), public.receive_vehicle(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.waive_reception(uuid,text), public.send_to_workshop(uuid), public.receive_vehicle(jsonb) TO authenticated;
