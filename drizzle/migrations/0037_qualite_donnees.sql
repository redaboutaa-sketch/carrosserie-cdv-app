-- Qualité des données : référentiel unique des règles, normalisation, état de chaque fiche et de chaque dossier.
-- Ajouts seulement. Aucune donnée existante n'est modifiée, sauf le lien client des dossiers quand il est certain.

-- ------------------------------------------------------------ Normalisation (reprise à l'identique dans src/lib/quality.ts)
CREATE FUNCTION public.phone_e164(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE
    WHEN x ~ '^0[1-9][0-9]{8}$' THEN '+33' || substr(x, 2)
    WHEN x ~ '^\+330?[1-9][0-9]{8}$' THEN regexp_replace(x, '^\+330?', '+33')
    WHEN x ~ '^\+33' THEN NULL
    WHEN x ~ '^\+[1-9][0-9]{6,14}$' THEN x END
  FROM (SELECT regexp_replace(regexp_replace(regexp_replace(coalesce(p, ''), '\(0\)', '', 'g'), '[\s.()/\u00a0\u202f-]', '', 'g'), '^00', '+') x) s $$;
CREATE FUNCTION public.plate_format(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE
    WHEN k ~ '^[A-HJ-NP-TV-Z]{2}[0-9]{3}[A-HJ-NP-TV-Z]{2}$' THEN substr(k, 1, 2) || '-' || substr(k, 3, 3) || '-' || substr(k, 6, 2)
    WHEN k ~ '^[0-9]{1,4}[A-Z]{1,3}(0[1-9]|[1-8][0-9]|9[0-5]|2[AB]|97[1-6])$' THEN regexp_replace(k, '^([0-9]{1,4})([A-Z]{1,3}?)(0[1-9]|[1-8][0-9]|9[0-5]|2[AB]|97[1-6])$', '\1 \2 \3') END
  FROM (SELECT regexp_replace(upper(coalesce(p, '')), '[^A-Z0-9]', '', 'g') k) s $$;
CREATE FUNCTION public.siret_ok(p text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT s ~ '^[0-9]{14}$' AND s !~ '^0+$' AND (
    (SELECT sum(CASE WHEN i % 2 = 1 THEN (d * 2) / 10 + (d * 2) % 10 ELSE d END) FROM (SELECT i, substr(s, i, 1)::integer d FROM generate_series(1, 14) i) x) % 10 = 0
    -- La Poste : règle propre à ses établissements.
    OR (s LIKE '356000000%' AND (SELECT sum(substr(s, i, 1)::integer) FROM generate_series(1, 14) i) % 5 = 0))
  FROM (SELECT CASE WHEN regexp_replace(coalesce(p, ''), '\s', '', 'g') ~ '^[0-9]{14}$' THEN regexp_replace(p, '\s', '', 'g') ELSE '00000000000000' END s) z $$;
CREATE FUNCTION public.placeholder(p text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT lower(btrim(coalesce(p, ''))) ~ '^(n[./]?a\.?|n[ée]ant|inconnue?|aucune?|sans|test|essai|client|x{2,}|\?+|[-._0]+|a compl[ée]ter|à compl[ée]ter|non renseign[ée]e?)$' $$;
CREATE FUNCTION public.person_name_ok(p text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT btrim(coalesce(p, '')) ~ '^[[:alpha:]][[:alpha:] .''’-]*$' AND NOT public.placeholder(p) $$;
CREATE FUNCTION public.email_ok(p text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT lower(coalesce(p, '')) ~ '^[a-z0-9._%+''-]+@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$' AND coalesce(p, '') !~ '\.\.' AND length(p) <= 254
    AND lower(p) !~ '^(aucun|inconnu|pasdemail|pas-de-mail|sansmail|noemail|noreply|no-reply|test)@' AND lower(p) !~ '@(example|exemple|test|aucun|inconnu)\.(com|fr|org|net)$' $$;

-- ------------------------------------------------------------ Champs ajoutés (vides : rien n'est supposé)
ALTER TABLE public.customers
  ADD COLUMN first_name text NOT NULL DEFAULT '' CHECK (length(first_name) <= 100),
  ADD COLUMN last_name text NOT NULL DEFAULT '' CHECK (length(last_name) <= 100),
  ADD COLUMN address_extra text NOT NULL DEFAULT '' CHECK (length(address_extra) <= 200),
  ADD COLUMN country text NOT NULL DEFAULT '' CHECK (country ~ '^([A-Z]{2})?$'),
  ADD COLUMN vat_number text NOT NULL DEFAULT '' CHECK (length(vat_number) <= 20),
  ADD COLUMN billing_address jsonb CHECK (jsonb_typeof(billing_address) = 'object'),
  ADD COLUMN email_rejected_at timestamptz,
  ADD COLUMN merged_into uuid REFERENCES public.customers(id),
  ADD COLUMN phone_e164 text GENERATED ALWAYS AS (public.phone_e164(phone)) STORED;
CREATE INDEX customers_phone_idx ON public.customers(phone_e164);
CREATE INDEX customers_email_idx ON public.customers(lower(email));
ALTER TABLE public.vehicles
  ADD COLUMN energy text NOT NULL DEFAULT '' CHECK (energy IN ('', 'Essence', 'Diesel', 'Hybride', 'Hybride rechargeable', 'Électrique', 'GPL', 'GNV', 'Éthanol', 'Hydrogène', 'Autre')),
  ADD COLUMN color text NOT NULL DEFAULT '' CHECK (length(color) <= 60),
  ADD COLUMN paint_code text NOT NULL DEFAULT '' CHECK (length(paint_code) <= 40),
  -- Cas particuliers : choisis explicitement et justifiés, jamais devinés.
  ADD COLUMN plate_kind text NOT NULL DEFAULT '' CHECK (plate_kind IN ('', 'etrangere', 'ancienne', 'collection', 'provisoire', 'non_immatricule')),
  ADD COLUMN plate_note text NOT NULL DEFAULT '' CHECK (length(plate_note) <= 500),
  ADD COLUMN vin_note text NOT NULL DEFAULT '' CHECK (length(vin_note) <= 500);
CREATE INDEX vehicles_vin_idx ON public.vehicles(vin) WHERE vin <> '';
ALTER TABLE public.cases
  ADD COLUMN customer_id uuid REFERENCES public.customers(id),
  ADD COLUMN care_mode text NOT NULL DEFAULT '' CHECK (care_mode IN ('', 'particulier', 'entreprise', 'assurance', 'mixte', 'autre')),
  ADD COLUMN care_note text NOT NULL DEFAULT '' CHECK (length(care_note) <= 500),
  ADD COLUMN damage text NOT NULL DEFAULT '' CHECK (length(damage) <= 4000),
  -- Véhicule déjà à l'atelier lors de la mise en place : les nouvelles règles l'avertissent sans l'arrêter.
  ADD COLUMN quality_grace boolean NOT NULL DEFAULT false;
-- Assurance à part : les techniciens lisent les dossiers, pas les montants ni les contrats.
CREATE TABLE public.case_claims (case_id uuid PRIMARY KEY REFERENCES public.cases(id) ON DELETE CASCADE, data jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(data) = 'object'), updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid);
ALTER TABLE public.case_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY case_claims_read ON public.case_claims FOR SELECT TO authenticated USING ((SELECT public.is_office()));
REVOKE ALL ON public.case_claims FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.case_claims TO authenticated, service_role;
CREATE INDEX cases_customer_idx ON public.cases(customer_id);
ALTER TABLE public.registry_events ADD COLUMN changes jsonb;
UPDATE public.cases SET quality_grace = true WHERE reception_origin <> '';
-- Seulement quand le nom du dossier est celui du propriétaire de la fiche. Les autres restent à confirmer par l'accueil.
UPDATE public.cases c SET customer_id = k.id FROM public.vehicles v JOIN public.customers k ON k.id = v.customer_id
 WHERE v.id = c.vehicle_id AND lower(btrim(k.name)) = lower(btrim(c.client_name));

CREATE FUNCTION public.set_case_customer() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF NEW.customer_id IS NULL AND NEW.vehicle_id IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.vehicle_id IS DISTINCT FROM NEW.vehicle_id) THEN
    SELECT v.customer_id INTO NEW.customer_id FROM public.vehicles v WHERE v.id = NEW.vehicle_id; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER set_case_customer BEFORE INSERT OR UPDATE OF vehicle_id ON public.cases FOR EACH ROW EXECUTE FUNCTION public.set_case_customer();

-- ------------------------------------------------------------ Référentiel des règles
-- gate : étape à partir de laquelle la règle bloque. 0 = jamais bloquante (avertissement).
CREATE TABLE public.data_rules (
  code text PRIMARY KEY CHECK (code ~ '^[a-z_]+\.[a-z_]+$'),
  entity text NOT NULL CHECK (entity IN ('client', 'vehicule', 'dossier', 'devis')),
  field text NOT NULL, label text NOT NULL, dimension text NOT NULL CHECK (dimension IN ('completude', 'validite', 'unicite', 'coherence', 'verification')),
  gate integer NOT NULL CHECK (gate BETWEEN 0 AND 9), condition text NOT NULL DEFAULT '', message text NOT NULL,
  derogable boolean NOT NULL DEFAULT false, position integer NOT NULL
);
INSERT INTO public.data_rules(position, code, entity, field, label, dimension, gate, condition, message, derogable) VALUES
(10,'client.nom','client','last_name','Nom','completude',1,'','Renseignez le nom du client',false),
(11,'client.prenom','client','first_name','Prénom','completude',1,'','Renseignez le prénom du client',false),
(12,'client.telephone','client','phone','Téléphone','validite',1,'','Renseignez un numéro de téléphone valide',false),
(13,'client.email','client','email','E-mail','validite',1,'','Renseignez une adresse e-mail valide',false),
(14,'client.pays','client','country','Pays','completude',1,'','Choisissez le pays du client',false),
(15,'client.societe','client','company','Raison sociale','completude',1,'Client professionnel','Renseignez la raison sociale',false),
(16,'client.siret','client','siret','SIRET','validite',1,'Client professionnel établi en France','Renseignez un numéro SIRET valide (14 chiffres)',false),
(17,'client.tva','client','vat_number','N° de TVA','completude',0,'Client professionnel','N° de TVA intracommunautaire à renseigner si l’entreprise est assujettie',false),
(18,'client.adresse','client','address','Adresse complète','completude',3,'','Complétez l’adresse du client : voie, code postal, ville et pays',false),
(19,'client.doublon','client','name','Doublon de client','unicite',0,'','Une autre fiche a le même téléphone, e-mail ou SIRET',false),
(20,'client.email_verifie','client','email','E-mail vérifié','verification',0,'','L’adresse e-mail n’a pas encore été confirmée par un code',false),
(30,'vehicule.immatriculation','vehicule','plate','Immatriculation','validite',2,'','Immatriculation non reconnue : corrigez-la ou indiquez le cas particulier et son motif',false),
(31,'vehicule.marque','vehicule','brand','Marque','completude',2,'','Renseignez la marque',false),
(32,'vehicule.modele','vehicule','model','Modèle','completude',2,'','Renseignez le modèle',false),
(33,'vehicule.vin','vehicule','vin','VIN','validite',6,'','Renseignez le numéro de série (VIN) relevé sur la carte grise ou le véhicule',false),
(34,'vehicule.mise_en_circulation','vehicule','first_registration','Première immatriculation','completude',6,'Véhicule immatriculé','Renseignez la date de première immatriculation',false),
(35,'vehicule.energie','vehicule','energy','Énergie','completude',6,'','Choisissez l’énergie du véhicule',false),
(36,'vehicule.couleur','vehicule','color','Couleur','completude',6,'','Renseignez la couleur du véhicule',false),
(37,'vehicule.code_peinture','vehicule','paint_code','Code peinture','completude',7,'Travaux de peinture','Relevez le code peinture avant de peindre',true),
(38,'vehicule.vin_doublon','vehicule','vin','VIN en double','unicite',6,'VIN renseigné','Ce VIN figure déjà sur une autre fiche véhicule',false),
(50,'dossier.client','dossier','customer_id','Client du dossier','coherence',3,'','Confirmez le client du dossier',false),
(51,'dossier.vehicule','dossier','vehicle_id','Véhicule du dossier','coherence',3,'','Reliez le dossier à sa fiche véhicule',false),
(52,'dossier.motif','dossier','reason','Motif','completude',3,'','Renseignez le motif de la demande',false),
(53,'dossier.dommages','dossier','damage','Description des dommages','completude',3,'Devis de carrosserie','Décrivez les dommages constatés',true),
(54,'dossier.photos','dossier','photos','Photos des dommages','completude',3,'Devis de carrosserie','Ajoutez au moins une photo des dommages',true),
(55,'dossier.prise_en_charge','dossier','care_mode','Mode de prise en charge','completude',3,'','Choisissez qui prend en charge les réparations',false),
(56,'dossier.assureur','dossier','claim.insurer','Compagnie d’assurance','completude',3,'Assurance ou prise en charge mixte','Renseignez la compagnie d’assurance',false),
(57,'dossier.sinistre','dossier','claim.number','N° de sinistre','completude',3,'Assurance ou prise en charge mixte','Renseignez le numéro de sinistre',true),
(58,'dossier.date_sinistre','dossier','claim.date','Date du sinistre','completude',3,'Assurance ou prise en charge mixte','Renseignez la date du sinistre',false),
(59,'dossier.repartition','dossier','claim.split','Franchise et répartition','coherence',7,'Assurance ou prise en charge mixte','Précisez la franchise et la part de l’assurance',false),
(60,'dossier.accord_assurance','dossier','claim.approval','Accord de prise en charge','verification',7,'Assurance ou prise en charge mixte','L’accord de prise en charge de l’assurance n’est pas enregistré',true),
(61,'dossier.kilometrage','dossier','mileage','Kilométrage','coherence',6,'','Relevez le kilométrage à la réception',false),
(62,'dossier.kilometrage_baisse','dossier','mileage','Kilométrage cohérent','coherence',6,'','Le kilométrage est inférieur au dernier relevé connu : corrigez-le ou justifiez-le',true),
(63,'dossier.affectation','dossier','tasks','Interventions affectées','completude',8,'','Chaque intervention doit avoir un technicien',false),
(64,'dossier.controle','dossier','quality','Points de contrôle qualité','completude',8,'','Renseignez tous les points du contrôle qualité',false),
(65,'dossier.facturation','dossier','billing','Facture conforme au devis','coherence',9,'Facture issue d’un devis','Le montant facturé diffère du devis accepté : justifiez l’écart',true),
(80,'devis.accepte','devis','status','Devis accepté','verification',6,'','Le devis doit être accepté par le client',false);
ALTER TABLE public.data_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY data_rules_read ON public.data_rules FOR SELECT TO authenticated USING ((SELECT public.is_staff()));

-- Exceptions justifiées : ajout et révocation, jamais d'effacement.
CREATE TABLE public.data_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  rule text NOT NULL REFERENCES public.data_rules(code),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 10 AND 1000),
  proof_path text NOT NULL DEFAULT '',
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz, revoked_by uuid
);
CREATE UNIQUE INDEX data_exceptions_active_idx ON public.data_exceptions(case_id, rule) WHERE revoked_at IS NULL;
ALTER TABLE public.data_exceptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY data_exceptions_read ON public.data_exceptions FOR SELECT TO authenticated USING ((SELECT public.is_supervisor()) OR (SELECT public.is_office()));
REVOKE ALL ON public.data_rules, public.data_exceptions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.data_rules, public.data_exceptions TO authenticated, service_role;

-- ------------------------------------------------------------ Évaluation : ok, manquant, invalide, tiers (en attente d'un tiers), sans_objet
CREATE FUNCTION public.customer_checks(c public.customers) RETURNS TABLE(rule text, state text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH x AS (SELECT c.kind <> 'Particulier' pro)
  SELECT 'client.nom', CASE WHEN btrim(c.last_name) = '' THEN 'manquant' WHEN person_name_ok(c.last_name) THEN 'ok' ELSE 'invalide' END
  UNION ALL SELECT 'client.prenom', CASE WHEN btrim(c.first_name) = '' THEN 'manquant' WHEN person_name_ok(c.first_name) THEN 'ok' ELSE 'invalide' END
  UNION ALL SELECT 'client.telephone', CASE WHEN btrim(c.phone) = '' THEN 'manquant' WHEN c.phone_e164 IS NULL THEN 'invalide' ELSE 'ok' END
  UNION ALL SELECT 'client.email', CASE WHEN btrim(c.email) = '' THEN 'manquant' WHEN email_ok(c.email) AND c.email_rejected_at IS NULL THEN 'ok' ELSE 'invalide' END
  UNION ALL SELECT 'client.pays', CASE WHEN c.country = '' THEN 'manquant' ELSE 'ok' END
  UNION ALL SELECT 'client.societe', CASE WHEN NOT pro THEN 'sans_objet' WHEN btrim(c.company) = '' THEN 'manquant' WHEN placeholder(c.company) THEN 'invalide' ELSE 'ok' END FROM x
  UNION ALL SELECT 'client.siret', CASE WHEN NOT pro OR c.country NOT IN ('', 'FR') THEN 'sans_objet' WHEN btrim(c.siret) = '' THEN 'manquant' WHEN siret_ok(c.siret) THEN 'ok' ELSE 'invalide' END FROM x
  UNION ALL SELECT 'client.tva', CASE WHEN NOT pro THEN 'sans_objet' WHEN btrim(c.vat_number) = '' THEN 'manquant' ELSE 'ok' END FROM x
  UNION ALL SELECT 'client.adresse', CASE WHEN btrim(c.address) = '' OR btrim(c.city) = '' OR btrim(c.postal_code) = '' OR c.country = '' THEN 'manquant'
    WHEN placeholder(c.address) OR placeholder(c.city) OR (c.country = 'FR' AND btrim(c.postal_code) !~ '^[0-9]{5}$') THEN 'invalide' ELSE 'ok' END
  UNION ALL SELECT 'client.doublon', CASE WHEN EXISTS(SELECT 1 FROM customers o WHERE o.id <> c.id AND o.merged_into IS NULL AND (o.phone_e164 = c.phone_e164 OR (c.email <> '' AND lower(o.email) = lower(c.email))
    OR (siret_ok(c.siret) AND regexp_replace(o.siret, '\s', '', 'g') = regexp_replace(c.siret, '\s', '', 'g')))) THEN 'invalide' ELSE 'ok' END
  UNION ALL SELECT 'client.email_verifie', CASE WHEN btrim(c.email) = '' THEN 'sans_objet' WHEN EXISTS(SELECT 1 FROM signature_requests r WHERE lower(r.signer_email) = lower(c.email) AND r.verified_at IS NOT NULL) THEN 'ok' ELSE 'tiers' END $$;

CREATE FUNCTION public.vehicle_checks(v public.vehicles) RETURNS TABLE(rule text, state text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT 'vehicule.immatriculation', CASE WHEN btrim(v.plate) = '' THEN 'manquant' WHEN v.plate_kind <> '' THEN CASE WHEN length(btrim(v.plate_note)) >= 5 THEN 'ok' ELSE 'invalide' END WHEN plate_format(v.plate) IS NULL THEN 'invalide' ELSE 'ok' END
  UNION ALL SELECT 'vehicule.marque', CASE WHEN btrim(v.brand) = '' THEN 'manquant' WHEN placeholder(v.brand) THEN 'invalide' ELSE 'ok' END
  UNION ALL SELECT 'vehicule.modele', CASE WHEN btrim(v.model) = '' THEN 'manquant' WHEN placeholder(v.model) THEN 'invalide' ELSE 'ok' END
  UNION ALL SELECT 'vehicule.vin', CASE WHEN v.vin ~ '^[A-HJ-NPR-Z0-9]{17}$' THEN 'ok' WHEN length(btrim(v.vin_note)) >= 5 THEN 'ok' WHEN v.vin = '' THEN 'manquant' ELSE 'invalide' END
  UNION ALL SELECT 'vehicule.mise_en_circulation', CASE WHEN v.plate_kind = 'non_immatricule' THEN 'sans_objet' WHEN v.first_registration IS NULL THEN 'manquant' WHEN v.first_registration > current_date OR v.first_registration < '1890-01-01' THEN 'invalide' ELSE 'ok' END
  UNION ALL SELECT 'vehicule.energie', CASE WHEN v.energy = '' THEN 'manquant' ELSE 'ok' END
  UNION ALL SELECT 'vehicule.couleur', CASE WHEN btrim(v.color) = '' THEN 'manquant' WHEN placeholder(v.color) THEN 'invalide' ELSE 'ok' END
  UNION ALL SELECT 'vehicule.vin_doublon', CASE WHEN v.vin = '' THEN 'sans_objet' WHEN EXISTS(SELECT 1 FROM vehicles o WHERE o.id <> v.id AND o.vin = v.vin) THEN 'invalide' ELSE 'ok' END $$;

CREATE FUNCTION public.case_checks(c public.cases) RETURNS TABLE(rule text, state text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE k public.customers; v public.vehicles; q public.quotes := public.current_quote(c.id); r public.inspections; ins jsonb; v_body boolean; v_paint boolean; v_insured boolean := c.care_mode IN ('assurance', 'mixte'); v_known integer; v_inv numeric;
BEGIN
  SELECT * INTO k FROM customers WHERE id = c.customer_id; SELECT * INTO v FROM vehicles WHERE id = c.vehicle_id;
  SELECT * INTO r FROM inspections WHERE case_id = c.id AND kind = 'reception' AND status IN ('signe', 'brouillon') ORDER BY (status = 'signe') DESC, version DESC LIMIT 1;
  ins := jsonb_strip_nulls(jsonb_build_object('insurer', nullif(q.insurance->>'name', ''), 'number', nullif(q.insurance->>'claim_number', ''), 'deductible', nullif(q.insurance->>'deductible', ''), 'covered', nullif(q.insurance->>'covered', ''))) || coalesce((SELECT data FROM case_claims WHERE case_id = c.id), '{}');
  v_body := q.template = 'carrosserie' OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(q.lines, '[]')) l WHERE l->>'kind' IN ('T1', 'T2', 'T3', 'Peinture'));
  v_paint := EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(q.lines, '[]')) l WHERE l->>'kind' = 'Peinture') OR EXISTS(SELECT 1 FROM tasks t WHERE t.case_id = c.id AND t.category = 'Peinture');
  IF k.id IS NOT NULL THEN RETURN QUERY SELECT * FROM customer_checks(k); END IF;
  IF v.id IS NOT NULL THEN RETURN QUERY SELECT * FROM vehicle_checks(v);
    RETURN QUERY SELECT 'vehicule.code_peinture', CASE WHEN NOT v_paint THEN 'sans_objet' WHEN btrim(v.paint_code) = '' OR placeholder(v.paint_code) THEN 'manquant' ELSE 'ok' END; END IF;
  RETURN QUERY SELECT 'dossier.client', CASE WHEN k.id IS NULL THEN 'manquant' WHEN k.merged_into IS NOT NULL THEN 'invalide' ELSE 'ok' END;
  RETURN QUERY SELECT 'dossier.vehicule', CASE WHEN v.id IS NULL THEN 'manquant' WHEN v.plate_key <> regexp_replace(upper(c.plate), '[^A-Z0-9]', '', 'g') THEN 'invalide' ELSE 'ok' END;
  RETURN QUERY SELECT 'dossier.motif', CASE WHEN length(btrim(coalesce(c.reason, ''))) < 3 THEN 'manquant' WHEN placeholder(c.reason) THEN 'invalide' ELSE 'ok' END;
  RETURN QUERY SELECT 'dossier.dommages', CASE WHEN NOT coalesce(v_body, false) THEN 'sans_objet' WHEN length(btrim(c.damage)) >= 5 OR jsonb_array_length(CASE jsonb_typeof(r.data->'damages') WHEN 'array' THEN r.data->'damages' ELSE '[]' END) > 0 THEN 'ok' ELSE 'manquant' END;
  RETURN QUERY SELECT 'dossier.photos', CASE WHEN NOT coalesce(v_body, false) THEN 'sans_objet' WHEN EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'dossiers' AND o.name LIKE c.id || '/%' AND lower(o.name) ~ '\.(jpe?g|png|webp|heic)$')
    OR EXISTS(SELECT 1 FROM inspection_photos p JOIN inspections i ON i.id = p.inspection_id WHERE i.case_id = c.id) THEN 'ok' ELSE 'manquant' END;
  RETURN QUERY SELECT 'dossier.prise_en_charge', CASE WHEN c.care_mode = '' THEN 'manquant' WHEN c.care_mode = 'autre' AND length(btrim(c.care_note)) < 5 THEN 'invalide' ELSE 'ok' END;
  RETURN QUERY SELECT 'dossier.assureur', CASE WHEN NOT v_insured THEN 'sans_objet' WHEN btrim(coalesce(ins->>'insurer', '')) = '' THEN 'manquant' ELSE 'ok' END;
  RETURN QUERY SELECT 'dossier.sinistre', CASE WHEN NOT v_insured THEN 'sans_objet' WHEN btrim(coalesce(ins->>'number', '')) = '' THEN 'manquant' ELSE 'ok' END;
  RETURN QUERY SELECT 'dossier.date_sinistre', CASE WHEN NOT v_insured THEN 'sans_objet' WHEN coalesce(ins->>'date', '') = '' THEN 'manquant' WHEN (ins->>'date')::date > current_date THEN 'invalide' ELSE 'ok' END;
  RETURN QUERY SELECT 'dossier.repartition', CASE WHEN NOT v_insured THEN 'sans_objet' WHEN ins->>'deductible' IS NULL OR coalesce((ins->>'covered')::numeric, 0) = 0 THEN 'manquant'
    WHEN q.id IS NOT NULL AND (ins->>'covered')::numeric > document_ttc(q.lines, q.vat_rate) THEN 'invalide' ELSE 'ok' END;
  RETURN QUERY SELECT 'dossier.accord_assurance', CASE WHEN NOT v_insured THEN 'sans_objet' WHEN ins->>'approval' = 'recu' AND length(btrim(coalesce(ins->>'approval_ref', ''))) >= 3 THEN 'ok' WHEN ins->>'approval' = 'refuse' THEN 'invalide' ELSE 'tiers' END;
  RETURN QUERY SELECT 'dossier.kilometrage', CASE WHEN r.data->>'mileage' ~ '^[1-9][0-9]{0,6}$' OR c.mileage > 0 THEN 'ok' ELSE 'manquant' END;
  -- Dernier relevé signé du même véhicule, hors de ce dossier.
  SELECT max((i.data->>'mileage')::integer) INTO v_known FROM inspections i JOIN cases o ON o.id = i.case_id WHERE o.vehicle_id = c.vehicle_id AND o.id <> c.id AND i.status = 'signe' AND i.signed_at < coalesce(r.signed_at, now()) AND i.data->>'mileage' ~ '^[0-9]{1,7}$';
  RETURN QUERY SELECT 'dossier.kilometrage_baisse', CASE WHEN v_known IS NULL OR r.id IS NULL OR coalesce(r.data->>'mileage', '') !~ '^[0-9]{1,7}$' THEN 'sans_objet' WHEN (r.data->>'mileage')::integer < v_known THEN 'invalide' ELSE 'ok' END;
  RETURN QUERY SELECT 'dossier.affectation', CASE WHEN NOT EXISTS(SELECT 1 FROM tasks t WHERE t.case_id = c.id) THEN 'sans_objet' WHEN EXISTS(SELECT 1 FROM tasks t WHERE t.case_id = c.id AND t.assignee_id IS NULL) THEN 'manquant' ELSE 'ok' END;
  RETURN QUERY SELECT 'dossier.controle', CASE WHEN c.quality_checked_at IS NULL THEN 'sans_objet' WHEN EXISTS(SELECT 1 FROM quality_checks z WHERE z.case_id = c.id AND z.conforming AND jsonb_array_length(z.checks) > 0) THEN 'ok' ELSE 'manquant' END;
  SELECT sum(document_ttc(i.lines, i.vat_rate)) INTO v_inv FROM invoices i WHERE i.quote_id = q.id;
  RETURN QUERY SELECT 'dossier.facturation', CASE WHEN v_inv IS NULL THEN 'sans_objet' WHEN abs(v_inv - document_ttc(q.lines, q.vat_rate)) > 0.01 THEN 'invalide' ELSE 'ok' END;
  RETURN QUERY SELECT 'devis.accepte', CASE WHEN c.reception_origin <> '' OR quote_state_of(c.id) = 'accepte' THEN 'ok' ELSE 'tiers' END;
END $$;

-- Règles non satisfaites d'un dossier pour une étape donnée, exceptions déduites. C'est la seule définition utilisée par les blocages.
CREATE FUNCTION public.gate_issues(p_case uuid, p_gate integer) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'entity', r.entity, 'field', r.field, 'label', r.label, 'message', r.message, 'state', k.state, 'gate', r.gate, 'derogable', r.derogable) ORDER BY r.position), '[]')
  FROM cases c CROSS JOIN LATERAL case_checks(c) k JOIN data_rules r ON r.code = k.rule
  WHERE c.id = p_case AND r.gate BETWEEN 1 AND p_gate AND k.state IN ('manquant', 'invalide', 'tiers')
    AND NOT EXISTS(SELECT 1 FROM data_exceptions e WHERE e.case_id = c.id AND e.rule = r.code AND e.revoked_at IS NULL AND r.derogable) $$;
CREATE FUNCTION public.assert_gate(p_case uuid, p_gate integer, p_action text) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE x jsonb;
BEGIN
  IF EXISTS(SELECT 1 FROM cases WHERE id = p_case AND quality_grace) THEN RETURN; END IF;
  x := public.gate_issues(p_case, p_gate);
  IF jsonb_array_length(x) > 0 THEN
    RAISE EXCEPTION '% : %', p_action, (SELECT string_agg(i->>'message', ' · ') FROM jsonb_array_elements(x) i) USING DETAIL = x::text, ERRCODE = 'P0001'; END IF;
END $$;

-- Indice de qualité : part des règles applicables satisfaites. Il informe, il n'autorise jamais rien.
CREATE FUNCTION public.case_quality(p_case uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.is_office() OR public.is_supervisor()) THEN RAISE EXCEPTION 'Réservé à l’accueil et à l’encadrement'; END IF;
  RETURN (WITH k AS (
      SELECT r.*, x.state, e.reason, e.created_at AS derogated_at, e.id AS exception_id, c.quality_grace FROM cases c CROSS JOIN LATERAL case_checks(c) x JOIN data_rules r ON r.code = x.rule
      LEFT JOIN data_exceptions e ON e.case_id = c.id AND e.rule = r.code AND e.revoked_at IS NULL WHERE c.id = p_case)
    SELECT jsonb_build_object('grace', bool_or(quality_grace),
      'score', round(100.0 * count(*) FILTER (WHERE state = 'ok') / nullif(count(*) FILTER (WHERE state <> 'sans_objet'), 0)),
      'scores', (SELECT jsonb_object_agg(entity, s) FROM (SELECT entity, round(100.0 * count(*) FILTER (WHERE state = 'ok') / nullif(count(*) FILTER (WHERE state <> 'sans_objet'), 0)) s FROM k GROUP BY entity) y),
      'dimensions', (SELECT jsonb_object_agg(dimension, s) FROM (SELECT dimension, round(100.0 * count(*) FILTER (WHERE state = 'ok') / nullif(count(*) FILTER (WHERE state <> 'sans_objet'), 0)) s FROM k GROUP BY dimension) y),
      'checks', jsonb_agg(jsonb_build_object('code', code, 'entity', entity, 'field', field, 'label', label, 'message', message, 'gate', gate, 'condition', condition, 'state', state, 'derogable', derogable, 'exception', reason, 'exception_id', exception_id) ORDER BY position))
    FROM k);
END $$;
