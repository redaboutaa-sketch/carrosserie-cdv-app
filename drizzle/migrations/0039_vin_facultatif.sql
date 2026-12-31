-- VIN facultatif (décision du responsable, 31/12/2026) : un VIN vide ne bloque aucune étape et ne pèse pas dans l'indice.
-- Un VIN saisi reste contrôlé : 17 caractères (ou motif) et absence de doublon.
CREATE OR REPLACE FUNCTION public.vehicle_checks(v public.vehicles) RETURNS TABLE(rule text, state text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT 'vehicule.immatriculation', CASE WHEN btrim(v.plate) = '' THEN 'manquant' WHEN v.plate_kind <> '' THEN CASE WHEN length(btrim(v.plate_note)) >= 5 THEN 'ok' ELSE 'invalide' END WHEN plate_format(v.plate) IS NULL THEN 'invalide' ELSE 'ok' END
  UNION ALL SELECT 'vehicule.marque', CASE WHEN btrim(v.brand) = '' THEN 'manquant' WHEN placeholder(v.brand) THEN 'invalide' ELSE 'ok' END
  UNION ALL SELECT 'vehicule.modele', CASE WHEN btrim(v.model) = '' THEN 'manquant' WHEN placeholder(v.model) THEN 'invalide' ELSE 'ok' END
  UNION ALL SELECT 'vehicule.vin', CASE WHEN v.vin = '' THEN 'sans_objet' WHEN v.vin ~ '^[A-HJ-NPR-Z0-9]{17}$' OR length(btrim(v.vin_note)) >= 5 THEN 'ok' ELSE 'invalide' END
  UNION ALL SELECT 'vehicule.mise_en_circulation', CASE WHEN v.plate_kind = 'non_immatricule' THEN 'sans_objet' WHEN v.first_registration IS NULL THEN 'manquant' WHEN v.first_registration > current_date OR v.first_registration < '1890-01-01' THEN 'invalide' ELSE 'ok' END
  UNION ALL SELECT 'vehicule.energie', CASE WHEN v.energy = '' THEN 'manquant' ELSE 'ok' END
  UNION ALL SELECT 'vehicule.couleur', CASE WHEN btrim(v.color) = '' THEN 'manquant' WHEN placeholder(v.color) THEN 'invalide' ELSE 'ok' END
  UNION ALL SELECT 'vehicule.vin_doublon', CASE WHEN v.vin = '' THEN 'sans_objet' WHEN EXISTS(SELECT 1 FROM vehicles o WHERE o.id <> v.id AND o.vin = v.vin) THEN 'invalide' ELSE 'ok' END $$;
UPDATE public.data_rules SET condition = 'VIN renseigné', message = 'Le VIN comporte 17 caractères, sans I, O ni Q : corrigez-le ou laissez le champ vide' WHERE code = 'vehicule.vin';
