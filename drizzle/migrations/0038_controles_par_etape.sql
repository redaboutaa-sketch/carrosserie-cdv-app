-- Qualité des données : contrôles à chaque étape. Ils passent tous par assert_gate / gate_issues (migration 0037).
CREATE FUNCTION pg_temp.patch(f regprocedure, old text, new text, n integer DEFAULT 1) RETURNS void LANGUAGE plpgsql AS $$
DECLARE src text := pg_get_functiondef(f); found integer := (length(src) - length(replace(src, old, ''))) / length(old);
BEGIN
  IF found <> n THEN RAISE EXCEPTION '% : passage trouvé % fois au lieu de % : %', f, found, n, left(old, 80); END IF;
  EXECUTE replace(src, old, new);
END $$;

-- ------------------------------------------------------------ Doublons
CREATE FUNCTION public.customer_matches(p_data jsonb, p_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_phone text := phone_e164(p_data->>'phone'); v_mail text := lower(btrim(coalesce(p_data->>'email', ''))); v_siret text := regexp_replace(coalesce(p_data->>'siret', ''), '\s', '', 'g');
  v_name text := lower(btrim(coalesce(nullif(btrim(coalesce(p_data->>'first_name', '') || ' ' || coalesce(p_data->>'last_name', '')), ''), p_data->>'name', ''))); v_company text := lower(btrim(coalesce(p_data->>'company', '')));
BEGIN
  IF auth.uid() IS NULL OR NOT (is_office() OR is_supervisor()) THEN RAISE EXCEPTION 'Réservé à l’accueil et à l’encadrement'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(m)), '[]') FROM (
    SELECT c.id, c.name, c.phone, c.email, c.company, array_remove(ARRAY[CASE WHEN c.phone_e164 = v_phone THEN 'téléphone' END, CASE WHEN v_mail <> '' AND lower(c.email) = v_mail THEN 'e-mail' END,
        CASE WHEN siret_ok(v_siret) AND regexp_replace(c.siret, '\s', '', 'g') = v_siret THEN 'SIRET' END, CASE WHEN v_company <> '' AND lower(c.company) = v_company THEN 'raison sociale' END,
        CASE WHEN length(v_name) > 3 AND lower(c.name) = v_name THEN 'nom' END], NULL) AS reasons
      FROM customers c WHERE c.id IS DISTINCT FROM p_id AND c.merged_into IS NULL) m WHERE cardinality(m.reasons) > 0);
END $$;

-- ------------------------------------------------------------ Étape 1 : client
CREATE OR REPLACE FUNCTION public.save_customer(p_data jsonb, p_id uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE o public.customers; n public.customers; result uuid; v_block text; v_twin jsonb; v_why text := btrim(coalesce(p_data->>'duplicate_reason', '')); v_changes jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'; END IF;
  IF p_id IS NOT NULL THEN
    SELECT * INTO o FROM customers WHERE id = p_id FOR UPDATE;
    IF o.id IS NULL THEN RAISE EXCEPTION 'Client introuvable'; END IF;
    IF o.merged_into IS NOT NULL THEN RAISE EXCEPTION 'Cette fiche a été fusionnée avec une autre'; END IF;
    IF p_data ? 'seen_at' AND (p_data->>'seen_at')::timestamptz IS DISTINCT FROM o.updated_at THEN RAISE EXCEPTION 'Cette fiche a été modifiée entre-temps : rechargez-la'; END IF;
  END IF;
  n := jsonb_populate_record(o, (SELECT coalesce(jsonb_object_agg(key, CASE WHEN jsonb_typeof(value) = 'string' THEN to_jsonb(btrim(regexp_replace(value #>> '{}', '\s+', ' ', 'g'))) ELSE value END), '{}') FROM jsonb_each(p_data)
    WHERE key IN ('kind', 'first_name', 'last_name', 'email', 'phone', 'address', 'address_extra', 'postal_code', 'city', 'country', 'company', 'siret', 'vat_number', 'billing_address')));
  n.kind := coalesce(n.kind, 'Particulier'); n.first_name := coalesce(n.first_name, ''); n.last_name := coalesce(n.last_name, ''); n.email := lower(coalesce(n.email, '')); n.phone := coalesce(n.phone, '');
  n.address := coalesce(n.address, ''); n.address_extra := coalesce(n.address_extra, ''); n.postal_code := coalesce(n.postal_code, ''); n.city := coalesce(n.city, ''); n.country := upper(coalesce(n.country, ''));
  n.company := coalesce(n.company, ''); n.siret := regexp_replace(coalesce(n.siret, ''), '\s', '', 'g'); n.vat_number := upper(regexp_replace(coalesce(n.vat_number, ''), '\s', '', 'g')); n.notes := coalesce(p_data->>'notes', o.notes, '');
  n.phone := coalesce(phone_e164(n.phone), n.phone); n.phone_e164 := phone_e164(n.phone);
  IF n.email IS DISTINCT FROM o.email THEN n.email_rejected_at := NULL; END IF;
  -- Nom affiché : celui de l'entreprise pour un professionnel, sinon prénom et nom. Une ancienne fiche garde le sien tant qu'ils manquent.
  n.name := CASE WHEN n.kind <> 'Particulier' AND n.company <> '' THEN n.company WHEN n.first_name <> '' AND n.last_name <> '' THEN n.first_name || ' ' || n.last_name ELSE coalesce(nullif(o.name, ''), nullif(btrim(p_data->>'name'), ''), '') END;
  -- Création : tout est exigé. Fiche existante : une valeur fausse ou effacée est refusée, un manque ancien reste « à compléter ».
  SELECT string_agg(r.message, ' · ' ORDER BY r.position) INTO v_block FROM customer_checks(n) k JOIN data_rules r ON r.code = k.rule
   WHERE k.rule <> 'client.doublon' AND ((r.gate = 1 AND k.state IN ('manquant', 'invalide') AND (o.id IS NULL OR NOT EXISTS(SELECT 1 FROM customer_checks(o) b WHERE b.rule = k.rule AND b.state = k.state)))
     OR (k.rule = 'client.adresse' AND k.state = 'invalide'));
  IF v_block IS NOT NULL THEN RAISE EXCEPTION 'Fiche client à compléter : %', v_block; END IF;
  IF n.vat_number <> '' AND n.vat_number !~ '^[A-Z]{2}[A-Z0-9]{2,13}$' THEN RAISE EXCEPTION 'N° de TVA invalide'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('client'));
  IF o.id IS NULL OR (n.phone, n.email, n.siret) IS DISTINCT FROM (o.phone, o.email, o.siret) THEN
    v_twin := (SELECT jsonb_agg(m) FROM jsonb_array_elements(customer_matches(to_jsonb(n), p_id)) m WHERE m->'reasons' ?| ARRAY['téléphone', 'e-mail', 'SIRET']);
    IF v_twin IS NOT NULL AND length(v_why) < 5 THEN RAISE EXCEPTION 'Ce client existe peut-être déjà : %. Utilisez sa fiche, ou indiquez pourquoi en créer une autre', (SELECT string_agg((m->>'name') || ' (' || (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(m->'reasons') x) || ')', ' ; ') FROM jsonb_array_elements(v_twin) m) USING DETAIL = v_twin::text; END IF;
  END IF;
  IF o.id IS NULL THEN
    INSERT INTO customers(kind, name, first_name, last_name, email, phone, address, address_extra, postal_code, city, country, company, siret, vat_number, billing_address, notes)
    VALUES (n.kind, n.name, n.first_name, n.last_name, n.email, n.phone, n.address, n.address_extra, n.postal_code, n.city, n.country, n.company, n.siret, n.vat_number, n.billing_address, n.notes) RETURNING id INTO result;
  ELSE
    UPDATE customers SET kind = n.kind, name = n.name, first_name = n.first_name, last_name = n.last_name, email = n.email, phone = n.phone, address = n.address, address_extra = n.address_extra, postal_code = n.postal_code, city = n.city,
      country = n.country, company = n.company, siret = n.siret, vat_number = n.vat_number, billing_address = n.billing_address, notes = n.notes, email_rejected_at = n.email_rejected_at, updated_at = clock_timestamp() WHERE id = o.id RETURNING id INTO result;
    -- Le journal garde le nom des champs modifiés, pas les données personnelles.
    SELECT jsonb_agg(a.key) INTO v_changes FROM jsonb_each(to_jsonb(o)) a JOIN jsonb_each(to_jsonb(n)) b USING (key) WHERE a.value IS DISTINCT FROM b.value AND a.key NOT IN ('updated_at', 'phone_e164', 'name');
  END IF;
  INSERT INTO registry_events(customer_id, actor_id, title, changes) VALUES (result, auth.uid(), CASE WHEN o.id IS NULL THEN 'Fiche client créée' ELSE 'Fiche client modifiée' END || CASE WHEN v_twin IS NOT NULL THEN ' · doublon possible assumé : ' || left(v_why, 300) ELSE '' END, v_changes);
  RETURN result;
END $$;

CREATE FUNCTION public.set_email_rejected(p_customer uuid, p_rejected boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'; END IF;
  UPDATE customers SET email_rejected_at = CASE WHEN p_rejected THEN now() END, updated_at = now() WHERE id = p_customer;
  IF NOT FOUND THEN RAISE EXCEPTION 'Client introuvable'; END IF;
  INSERT INTO registry_events(customer_id, actor_id, title) VALUES (p_customer, auth.uid(), CASE WHEN p_rejected THEN 'Adresse e-mail signalée comme rejetée' ELSE 'Adresse e-mail de nouveau utilisable' END);
END $$;

-- Fusion décidée par l'administrateur : la fiche écartée reste consultable et rien n'est effacé.
CREATE FUNCTION public.merge_customers(p_keep uuid, p_drop uuid, p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE k public.customers; d public.customers;
BEGIN
  IF auth.uid() IS NULL OR NOT has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'La fusion est réservée à l’administrateur'; END IF;
  IF p_keep = p_drop THEN RAISE EXCEPTION 'Choisissez deux fiches différentes'; END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 5 THEN RAISE EXCEPTION 'Indiquez le motif de la fusion'; END IF;
  PERFORM 1 FROM customers WHERE id IN (p_keep, p_drop) ORDER BY id FOR UPDATE;
  SELECT * INTO k FROM customers WHERE id = p_keep AND merged_into IS NULL; SELECT * INTO d FROM customers WHERE id = p_drop AND merged_into IS NULL;
  IF k.id IS NULL OR d.id IS NULL THEN RAISE EXCEPTION 'Fiche introuvable ou déjà fusionnée'; END IF;
  INSERT INTO registry_events(customer_id, actor_id, title, changes) VALUES (d.id, auth.uid(), 'Fiche fusionnée avec une autre · ' || left(btrim(p_reason), 300), jsonb_build_object('merged_into', k.id,
    'vehicles', (SELECT jsonb_agg(id) FROM vehicles WHERE customer_id = d.id), 'cases', (SELECT jsonb_agg(id) FROM cases WHERE customer_id = d.id))), (k.id, auth.uid(), 'Fiche complétée par fusion · ' || left(btrim(p_reason), 300), jsonb_build_object('merged_from', d.id));
  UPDATE vehicles SET customer_id = k.id, updated_at = now() WHERE customer_id = d.id;
  UPDATE cases SET customer_id = k.id WHERE customer_id = d.id;
  UPDATE customers SET merged_into = k.id, updated_at = now() WHERE id = d.id;
END $$;

-- ------------------------------------------------------------ Étape 2 : véhicule
CREATE OR REPLACE FUNCTION public.save_vehicle(p_data jsonb, p_id uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE o public.vehicles; n public.vehicles; result uuid; v_block text; v_changes jsonb; v_twin text;
BEGIN
  IF auth.uid() IS NULL OR NOT is_supervisor() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'; END IF;
  IF p_id IS NOT NULL THEN SELECT * INTO o FROM vehicles WHERE id = p_id FOR UPDATE; IF o.id IS NULL THEN RAISE EXCEPTION 'Véhicule introuvable'; END IF;
    IF p_data ? 'seen_at' AND (p_data->>'seen_at')::timestamptz IS DISTINCT FROM o.updated_at THEN RAISE EXCEPTION 'Cette fiche a été modifiée entre-temps : rechargez-la'; END IF; END IF;
  IF coalesce(p_data->>'mileage', '0') !~ '^\d{0,7}$' THEN RAISE EXCEPTION 'Kilométrage invalide'; END IF;
  -- Une valeur absente de l'envoi garde sa valeur : elle n'est jamais effacée en silence.
  n := jsonb_populate_record(o, (SELECT coalesce(jsonb_object_agg(key, CASE WHEN jsonb_typeof(value) = 'string' THEN CASE WHEN btrim(value #>> '{}') = '' AND key IN ('mileage', 'first_registration', 'customer_id') THEN 'null'::jsonb ELSE to_jsonb(btrim(value #>> '{}')) END ELSE value END), '{}') FROM jsonb_each(p_data)
    WHERE key IN ('customer_id', 'plate', 'vin', 'brand', 'model', 'engine', 'mileage', 'first_registration', 'notes', 'energy', 'color', 'paint_code', 'plate_kind', 'plate_note', 'vin_note')));
  n.plate := upper(coalesce(n.plate, '')); n.vin := regexp_replace(upper(coalesce(n.vin, '')), '[\s-]', '', 'g'); n.brand := coalesce(n.brand, ''); n.model := coalesce(n.model, ''); n.engine := coalesce(n.engine, ''); n.mileage := coalesce(n.mileage, 0); n.notes := coalesce(n.notes, '');
  n.energy := coalesce(n.energy, ''); n.color := coalesce(n.color, ''); n.paint_code := upper(coalesce(n.paint_code, '')); n.plate_kind := coalesce(n.plate_kind, ''); n.plate_note := coalesce(n.plate_note, ''); n.vin_note := coalesce(n.vin_note, '');
  IF n.plate_kind = '' THEN n.plate := coalesce(plate_format(n.plate), n.plate); END IF;
  IF n.customer_id IS NULL OR NOT EXISTS(SELECT 1 FROM customers WHERE id = n.customer_id AND merged_into IS NULL) THEN RAISE EXCEPTION 'Choisissez un client existant'; END IF;
  SELECT string_agg(r.message, ' · ' ORDER BY r.position) INTO v_block FROM vehicle_checks(n) k JOIN data_rules r ON r.code = k.rule
   WHERE (r.gate = 2 AND k.state IN ('manquant', 'invalide') OR k.rule IN ('vehicule.vin', 'vehicule.mise_en_circulation', 'vehicule.couleur') AND k.state = 'invalide')
     AND (o.id IS NULL OR NOT EXISTS(SELECT 1 FROM vehicle_checks(o) b WHERE b.rule = k.rule AND b.state = k.state));
  IF v_block IS NOT NULL THEN RAISE EXCEPTION 'Fiche véhicule à compléter : %', v_block; END IF;
  IF n.vin <> '' THEN PERFORM pg_advisory_xact_lock(hashtext('vin:' || n.vin)); END IF;
  IF n.vin <> '' AND n.vin IS DISTINCT FROM o.vin THEN
    SELECT string_agg(plate, ', ') INTO v_twin FROM vehicles WHERE vin = n.vin AND id IS DISTINCT FROM o.id;
    IF v_twin IS NOT NULL THEN RAISE EXCEPTION 'Ce VIN figure déjà sur la fiche du véhicule %', v_twin; END IF;
  END IF;
  IF o.id IS NOT NULL AND o.customer_id <> n.customer_id AND (p_data->>'change_owner') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Ce véhicule appartient à un autre client : confirmez le changement de propriétaire'; END IF;
  IF o.id IS NOT NULL AND n.mileage < o.mileage AND length(btrim(coalesce(p_data->>'mileage_reason', ''))) < 5 THEN RAISE EXCEPTION 'Le kilométrage est inférieur au précédent (% km) : indiquez le motif de la correction', o.mileage; END IF;
  IF o.id IS NULL THEN
    INSERT INTO vehicles(customer_id, plate, vin, brand, model, engine, mileage, first_registration, notes, energy, color, paint_code, plate_kind, plate_note, vin_note)
    VALUES (n.customer_id, n.plate, n.vin, n.brand, n.model, n.engine, n.mileage, n.first_registration, n.notes, n.energy, n.color, n.paint_code, n.plate_kind, n.plate_note, n.vin_note) RETURNING id INTO result;
  ELSE
    UPDATE vehicles SET customer_id = n.customer_id, plate = n.plate, vin = n.vin, brand = n.brand, model = n.model, engine = n.engine, mileage = n.mileage, first_registration = n.first_registration, notes = n.notes, energy = n.energy, color = n.color,
      paint_code = n.paint_code, plate_kind = n.plate_kind, plate_note = n.plate_note, vin_note = n.vin_note, updated_at = clock_timestamp() WHERE id = o.id RETURNING id INTO result;
    SELECT jsonb_object_agg(a.key, jsonb_build_array(a.value, b.value)) INTO v_changes FROM jsonb_each(to_jsonb(o)) a JOIN jsonb_each(to_jsonb(n)) b USING (key) WHERE a.value IS DISTINCT FROM b.value AND a.key NOT IN ('updated_at', 'plate_key', 'notes');
  END IF;
  INSERT INTO registry_events(customer_id, vehicle_id, actor_id, title, changes) VALUES (n.customer_id, result, auth.uid(), CASE WHEN o.id IS NULL THEN 'Fiche véhicule créée' WHEN o.customer_id <> n.customer_id THEN 'Changement de propriétaire · ' || n.plate ELSE 'Fiche véhicule modifiée' END
    || CASE WHEN o.mileage > n.mileage THEN ' · kilométrage corrigé : ' || left(btrim(p_data->>'mileage_reason'), 200) ELSE '' END, v_changes);
  RETURN result;
END $$;
-- L'accueil transmet tous les champs du véhicule, y compris les cas particuliers.
SELECT pg_temp.patch('public.receive_vehicle(jsonb)', 'jsonb_build_object(''customer_id'', v_customer, ''plate'', p_data->>''plate'', ''brand'', car->>''brand'', ''model'', car->>''model'', ''vin'', coalesce(car->>''vin'', ''''), ''mileage'', coalesce(km, 0))',
  'car || jsonb_build_object(''customer_id'', v_customer, ''plate'', p_data->>''plate'', ''mileage'', coalesce(km, 0))');
SELECT pg_temp.patch('public.receive_vehicle(jsonb)', 'IF length(btrim(coalesce(p_data->''customer''->>''name'', ''''))) = 0 THEN RAISE EXCEPTION ''Renseignez le nom du client''; END IF;', '');
SELECT pg_temp.patch('public.receive_vehicle(jsonb)', 'FROM public.customers WHERE id = v_customer)', 'FROM public.customers WHERE id = v_customer AND merged_into IS NULL)');
-- Le motif reste obligatoire par tous les chemins.
SELECT pg_temp.patch('public.create_vehicle_case(uuid,jsonb)', 'IF v.id IS NULL THEN RAISE EXCEPTION ''Véhicule introuvable''; END IF;', 'IF v.id IS NULL THEN RAISE EXCEPTION ''Véhicule introuvable''; END IF;
 IF length(btrim(coalesce(p_data->>''reason'', ''''))) < 3 THEN RAISE EXCEPTION ''Renseignez le motif de la visite''; END IF;');
SELECT pg_temp.patch('public.edit_case(uuid,jsonb)', 'UPDATE public.cases SET', 'IF p_data ? ''reason'' AND length(btrim(coalesce(p_data->>''reason'', ''''))) < 3 AND length(btrim(c.reason)) >= 3 THEN RAISE EXCEPTION ''Le motif ne peut pas être effacé''; END IF; IF p_data ? ''client_name'' AND btrim(p_data->>''client_name'') = '''' THEN RAISE EXCEPTION ''Renseignez le nom du client''; END IF; UPDATE public.cases SET');

-- ------------------------------------------------------------ Dossier : prise en charge, dommages, client
CREATE FUNCTION public.save_case_quality(p_case uuid, p_data jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.cases; v_claim jsonb; v_customer uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT (is_supervisor() OR is_office()) THEN RAISE EXCEPTION 'Réservé à l’accueil et à l’encadrement'; END IF;
  SELECT * INTO c FROM cases WHERE id = p_case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF c.returned_at IS NOT NULL OR c.closed_at IS NOT NULL THEN RAISE EXCEPTION 'Ce dossier est clos'; END IF;
  IF p_data ? 'claim' THEN
    IF NOT is_office() THEN RAISE EXCEPTION 'Les informations d’assurance sont réservées à l’accueil et à l’administratif'; END IF;
    IF jsonb_typeof(p_data->'claim') <> 'object' OR length((p_data->'claim')::text) > 6000 THEN RAISE EXCEPTION 'Informations d’assurance invalides'; END IF;
    SELECT coalesce(jsonb_object_agg(key, CASE WHEN jsonb_typeof(value) = 'string' THEN to_jsonb(btrim(value #>> '{}')) ELSE value END), '{}') INTO v_claim FROM jsonb_each(p_data->'claim')
     WHERE key IN ('insurer', 'number', 'date', 'policy', 'expert', 'expert_contact', 'report', 'approval', 'approval_ref', 'deductible', 'covered') AND value <> 'null' AND value #>> '{}' <> '';
    IF v_claim ? 'date' AND (v_claim->>'date' !~ '^\d{4}-\d\d-\d\d$' OR (v_claim->>'date')::date > current_date) THEN RAISE EXCEPTION 'La date du sinistre ne peut pas être future'; END IF;
    IF coalesce(v_claim->>'approval', 'attendu') NOT IN ('attendu', 'recu', 'refuse') OR coalesce(v_claim->>'report', 'attendu') NOT IN ('attendu', 'recu') THEN RAISE EXCEPTION 'État de l’accord invalide'; END IF;
    IF v_claim->>'approval' = 'recu' AND length(coalesce(v_claim->>'approval_ref', '')) < 3 THEN RAISE EXCEPTION 'Indiquez la référence de l’accord reçu'; END IF;
    IF coalesce(v_claim->>'deductible', '0') !~ '^\d{1,7}(\.\d{1,2})?$' OR coalesce(v_claim->>'covered', '0') !~ '^\d{1,7}(\.\d{1,2})?$' THEN RAISE EXCEPTION 'Montant d’assurance invalide'; END IF;
  END IF;
  v_customer := CASE WHEN p_data ? 'customer_id' THEN (p_data->>'customer_id')::uuid ELSE c.customer_id END;
  IF v_customer IS NOT NULL AND NOT EXISTS(SELECT 1 FROM customers WHERE id = v_customer AND merged_into IS NULL) THEN RAISE EXCEPTION 'Client introuvable'; END IF;
  UPDATE cases SET care_mode = coalesce(p_data->>'care_mode', care_mode), care_note = left(btrim(coalesce(p_data->>'care_note', care_note)), 500), damage = left(btrim(coalesce(p_data->>'damage', damage)), 4000), customer_id = v_customer WHERE id = c.id;
  IF v_claim IS NOT NULL THEN INSERT INTO case_claims(case_id, data, updated_by) VALUES (c.id, v_claim, auth.uid()) ON CONFLICT (case_id) DO UPDATE SET data = excluded.data, updated_at = now(), updated_by = excluded.updated_by; END IF;
  INSERT INTO events(case_id, actor_id, title) VALUES (c.id, auth.uid(), 'Informations du dossier mises à jour · ' || (SELECT string_agg(CASE key WHEN 'care_mode' THEN 'prise en charge' WHEN 'claim' THEN 'assurance' WHEN 'damage' THEN 'dommages' WHEN 'customer_id' THEN 'client' ELSE 'précisions' END, ', ') FROM jsonb_object_keys(p_data) key));
END $$;

-- ------------------------------------------------------------ Exceptions
CREATE FUNCTION public.grant_exception(p_case uuid, p_rule text, p_reason text, p_proof text DEFAULT '') RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.data_rules; result uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'Les exceptions sont réservées à l’administrateur'; END IF;
  SELECT * INTO r FROM data_rules WHERE code = p_rule;
  IF r.code IS NULL THEN RAISE EXCEPTION 'Règle inconnue'; END IF;
  IF NOT r.derogable THEN RAISE EXCEPTION 'Aucune exception n’est possible pour « % »', r.label; END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 10 THEN RAISE EXCEPTION 'Motivez l’exception (10 caractères au moins)'; END IF;
  IF coalesce(p_proof, '') <> '' AND (p_proof NOT LIKE p_case || '/%' OR NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id = 'dossiers' AND name = p_proof)) THEN RAISE EXCEPTION 'Justificatif introuvable dans ce dossier'; END IF;
  PERFORM 1 FROM cases WHERE id = p_case AND returned_at IS NULL AND closed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dossier introuvable ou clos'; END IF;
  INSERT INTO data_exceptions(case_id, rule, reason, proof_path, created_by) VALUES (p_case, p_rule, btrim(p_reason), coalesce(p_proof, ''), auth.uid()) RETURNING id INTO result;
  INSERT INTO events(case_id, actor_id, title) VALUES (p_case, auth.uid(), 'Exception accordée · ' || r.label || ' · ' || left(btrim(p_reason), 400));
  RETURN result;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Une exception est déjà active pour cette règle';
END $$;
CREATE FUNCTION public.revoke_exception(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE e public.data_exceptions;
BEGIN
  IF auth.uid() IS NULL OR NOT has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'Les exceptions sont réservées à l’administrateur'; END IF;
  UPDATE data_exceptions SET revoked_at = now(), revoked_by = auth.uid() WHERE id = p_id AND revoked_at IS NULL RETURNING * INTO e;
  IF e.id IS NULL THEN RAISE EXCEPTION 'Exception introuvable'; END IF;
  INSERT INTO events(case_id, actor_id, title) SELECT e.case_id, auth.uid(), 'Exception retirée · ' || label FROM data_rules WHERE code = e.rule;
END $$;

-- ------------------------------------------------------------ Étapes 3 à 9
-- 3. Finalisation : les manques du dossier s'ajoutent aux contrôles du devis.
SELECT pg_temp.patch('public.quote_issues(quotes)', '  RETURN r;', '  IF c.id IS NOT NULL AND NOT c.quality_grace THEN
    r := r || coalesce((SELECT jsonb_agg(i || jsonb_build_object(''level'', ''bloquant'')) FROM jsonb_array_elements(public.gate_issues(c.id, 3)) i WHERE NOT (i->>''code'' = ''dossier.vehicule'' AND r @> ''[{"code": "vehicule"}]'')), ''[]'');
    r := (SELECT coalesce(jsonb_agg(CASE WHEN i->>''code'' = ''adresse'' THEN i || ''{"level": "bloquant"}'' ELSE i END ORDER BY n), ''[]'') FROM jsonb_array_elements(r) WITH ORDINALITY x(i, n));
  END IF;
  RETURN r;');
SELECT pg_temp.patch('public.quote_issues(quotes)', '  IF btrim(q.customer_address) = ''''', '  IF btrim(q.customer_email) <> '''' AND EXISTS(SELECT 1 FROM public.customers k WHERE k.id = c.customer_id AND k.email <> '''' AND lower(k.email) <> lower(btrim(q.customer_email))) THEN r := r || jsonb_build_object(''code'', ''email_different'', ''level'', ''avertissement'', ''message'', ''L’adresse e-mail du devis diffère de celle de la fiche client''); END IF;
  IF btrim(q.customer_address) = ''''');
-- 4. Envoi : une adresse signalée comme rejetée ne reçoit plus rien tant qu'elle n'est pas corrigée.
CREATE FUNCTION public.assert_recipient(p_case uuid, p_email text) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM cases c JOIN customers k ON k.id = c.customer_id WHERE c.id = p_case AND k.email_rejected_at IS NOT NULL AND lower(k.email) = lower(btrim(p_email))) THEN
    RAISE EXCEPTION 'L’adresse e-mail du client est signalée comme rejetée : corrigez sa fiche avant l’envoi'; END IF;
END $$;
SELECT pg_temp.patch('public.claim_quote_send(uuid)', '  missing := public.company_missing_fields();', '  PERFORM public.assert_recipient(q.case_id, q.customer_email);
  missing := public.company_missing_fields();');
CREATE FUNCTION public.guard_signature_recipient() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN PERFORM assert_recipient(NEW.case_id, NEW.signer_email); RETURN NEW; END $$;
CREATE TRIGGER guard_signature_recipient BEFORE INSERT ON public.signature_requests FOR EACH ROW EXECUTE FUNCTION public.guard_signature_recipient();
-- 6. Réception : le devis accepté reste vérifié d'abord, puis l'identité du véhicule et du client.
SELECT pg_temp.patch('public.sign_inspection(uuid,integer,uuid[],jsonb,jsonb)', '    IF jsonb_typeof(d->''keys'') IS DISTINCT FROM ''number'' THEN RAISE EXCEPTION ''Renseignez le nombre de clés remises''; END IF;',
  '    IF jsonb_typeof(d->''keys'') IS DISTINCT FROM ''number'' THEN RAISE EXCEPTION ''Renseignez le nombre de clés remises''; END IF;
    IF c.reception_origin = '''' THEN PERFORM public.assert_gate(c.id, 6, ''Réception impossible''); END IF;');
SELECT pg_temp.patch('public.sign_inspection(uuid,integer,uuid[],jsonb,jsonb)', 'UPDATE public.cases SET mileage = km WHERE id = c.id AND mileage IS DISTINCT FROM km;', 'UPDATE public.cases SET mileage = km WHERE id = c.id AND mileage IS DISTINCT FROM km;
    UPDATE public.vehicles SET mileage = km, updated_at = now() WHERE id = c.vehicle_id AND mileage < km;');
-- 7. Démarrage des travaux.
CREATE FUNCTION public.gate_text(p_case uuid, p_gate integer) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT string_agg(i->>'message', ' · ') FROM jsonb_array_elements(CASE WHEN EXISTS(SELECT 1 FROM cases WHERE id = p_case AND quality_grace) THEN '[]' ELSE gate_issues(p_case, p_gate) END) i $$;
SELECT pg_temp.patch('public.start_refusal(uuid,uuid,boolean)', 'enregistrez l’accord du client'' END', 'enregistrez l’accord du client'' ELSE ''Travaux à préparer : '' || public.gate_text(p_case, 7) END');
-- 8. Contrôle qualité : tous les points de la liste, pour chaque véhicule.
SELECT pg_temp.patch('public.quality_check(uuid,boolean,text,text[],jsonb)', '    UPDATE public.cases SET quality_checked_at = now(), quality_checked_by = auth.uid()', '    IF NOT c.quality_grace AND EXISTS(SELECT 1 FROM public.inspection_checklist k WHERE k.active AND k.phase = ''controle'' AND k.scope = ''toutes'' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(v_checks) pt(v) WHERE pt.v->>''label'' = k.label)) THEN RAISE EXCEPTION ''Renseignez tous les points du contrôle qualité''; END IF;
    PERFORM public.assert_gate(c.id, 8, ''Contrôle qualité impossible'');
    UPDATE public.cases SET quality_checked_at = now(), quality_checked_by = auth.uid()');
SELECT pg_temp.patch('public.case_action(text,uuid,jsonb)', 'PERFORM public.quality_check(c.id,true,p_data->>''notes'');', 'PERFORM public.quality_check(c.id,true,p_data->>''notes'',''{}'',p_data);');
-- 9. Facturation : identité et adresse du client, montant conforme au devis accepté sauf écart justifié.
SELECT pg_temp.patch('public.invoice_draft_action(text,uuid,jsonb)', '    INSERT INTO public.invoices(quote_id,', '    SELECT * INTO c FROM public.cases WHERE id = d.case_id;
    IF NOT c.quality_grace THEN
      IF btrim(d.customer_address) = '''' THEN RAISE EXCEPTION ''Facturation impossible : renseignez l’adresse du client''; END IF;
      IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.gate_issues(c.id, 3)) i WHERE i->>''entity'' = ''client'') THEN RAISE EXCEPTION ''Facturation impossible : %'', (SELECT string_agg(i->>''message'', '' · '') FROM jsonb_array_elements(public.gate_issues(c.id, 3)) i WHERE i->>''entity'' = ''client''); END IF;
      IF d.quote_id IS NOT NULL AND abs(public.document_ttc(d.lines, d.vat_rate) - public.document_ttc(q.lines, q.vat_rate)) > 0.01 AND NOT EXISTS(SELECT 1 FROM public.data_exceptions e WHERE e.case_id = c.id AND e.rule = ''dossier.facturation'' AND e.revoked_at IS NULL) THEN
        RAISE EXCEPTION ''Le montant de la facture diffère du devis accepté : préparez un devis complémentaire, ou demandez une exception justifiée à l’administrateur''; END IF;
    END IF;
    INSERT INTO public.invoices(quote_id,');

-- ------------------------------------------------------------ Tableau de bord
CREATE FUNCTION public.quality_board() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (is_lead() OR is_billing()) THEN RAISE EXCEPTION 'Réservé aux responsables et au service administratif'; END IF;
  RETURN (WITH ck AS (
      SELECT 'client' AS entity, c.id, c.name AS label, k.rule, k.state, NULL::integer AS number, false AS grace FROM customers c CROSS JOIN LATERAL customer_checks(c) k WHERE c.merged_into IS NULL
      UNION ALL SELECT 'vehicule', v.id, v.plate || ' · ' || v.brand || ' ' || v.model, k.rule, k.state, NULL, false FROM vehicles v CROSS JOIN LATERAL vehicle_checks(v) k
      UNION ALL SELECT 'dossier', c.id, c.plate || ' · ' || c.client_name, k.rule, k.state, c.number::integer, c.quality_grace FROM cases c CROSS JOIN LATERAL case_checks(c) k WHERE c.returned_at IS NULL AND c.closed_at IS NULL AND (k.rule LIKE 'dossier.%' OR k.rule IN ('devis.accepte', 'vehicule.code_peinture'))),
    j AS (SELECT ck.*, r.label AS rule_label, r.message, r.gate, r.dimension, r.position, EXISTS(SELECT 1 FROM data_exceptions e WHERE e.case_id = ck.id AND e.rule = ck.rule AND e.revoked_at IS NULL) AS excused FROM ck JOIN data_rules r ON r.code = ck.rule WHERE state <> 'sans_objet'),
    f AS (SELECT entity, id, label, max(number) AS number, bool_or(grace) AS grace, round(100.0 * count(*) FILTER (WHERE state = 'ok') / count(*)) AS score,
        coalesce(jsonb_agg(jsonb_build_object('code', rule, 'label', rule_label, 'message', message, 'state', state, 'gate', gate) ORDER BY gate = 0, gate, position) FILTER (WHERE state <> 'ok' AND NOT excused), '[]') AS issues FROM j GROUP BY entity, id, label)
    SELECT jsonb_build_object('score', (SELECT round(100.0 * count(*) FILTER (WHERE state = 'ok') / nullif(count(*), 0)) FROM j),
      'entities', (SELECT jsonb_object_agg(entity, x) FROM (SELECT entity, jsonb_build_object('score', round(avg(score)), 'total', count(*), 'complete', count(*) FILTER (WHERE issues = '[]')) x FROM f GROUP BY entity) y),
      'dimensions', (SELECT jsonb_object_agg(dimension, s) FROM (SELECT dimension, round(100.0 * count(*) FILTER (WHERE state = 'ok') / count(*)) s FROM j GROUP BY dimension) y),
      'rules', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', rule, 'label', rule_label, 'entity', entity, 'gate', gate, 'count', n) ORDER BY n DESC, rule), '[]') FROM (SELECT rule, rule_label, entity, gate, count(*) n FROM j WHERE state <> 'ok' AND NOT excused GROUP BY 1, 2, 3, 4) y),
      'rows', (SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY score, label), '[]') FROM f WHERE issues <> '[]'),
      'exceptions', (SELECT count(*) FROM data_exceptions WHERE revoked_at IS NULL),
      'history', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', day, 'score', score) ORDER BY day), '[]') FROM (SELECT * FROM quality_history ORDER BY day DESC LIMIT 90) h)));
END $$;
CREATE TABLE public.quality_history (day date PRIMARY KEY, score integer NOT NULL CHECK (score BETWEEN 0 AND 100), detail jsonb NOT NULL);
ALTER TABLE public.quality_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.quality_history FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.quality_history TO service_role;
-- Relevé quotidien de l'indice, enregistré à l'ouverture du tableau de bord : aucun traitement automatique supplémentaire.
CREATE FUNCTION public.record_quality() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b jsonb := quality_board();
BEGIN
  IF b->>'score' IS NOT NULL THEN INSERT INTO quality_history(day, score, detail) VALUES ((now() AT TIME ZONE 'Europe/Paris')::date, (b->>'score')::integer, b->'entities') ON CONFLICT (day) DO UPDATE SET score = excluded.score, detail = excluded.detail; END IF;
  RETURN b;
END $$;

-- ------------------------------------------------------------ Droits : aucun accès anonyme, fonctions internes fermées
DO $$ DECLARE f regprocedure; BEGIN
  FOR f IN SELECT oid::regprocedure FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('phone_e164', 'plate_format', 'siret_ok', 'placeholder', 'person_name_ok', 'email_ok', 'set_case_customer', 'customer_checks', 'vehicle_checks', 'case_checks', 'gate_issues', 'assert_gate', 'gate_text', 'assert_recipient', 'guard_signature_recipient',
    'case_quality', 'customer_matches', 'set_email_rejected', 'merge_customers', 'save_case_quality', 'grant_exception', 'revoke_exception', 'quality_board', 'record_quality', 'save_customer', 'save_vehicle') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f); END LOOP;
  -- Colonne calculée : le serveur doit pouvoir l'évaluer quand il écrit une fiche.
  GRANT EXECUTE ON FUNCTION public.phone_e164(text) TO service_role;
  FOR f IN SELECT oid::regprocedure FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('case_quality', 'customer_matches', 'set_email_rejected', 'merge_customers', 'save_case_quality', 'grant_exception', 'revoke_exception', 'quality_board', 'record_quality', 'save_customer', 'save_vehicle') LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f); END LOOP;
END $$;
