-- Fiche dossier : faits nécessaires à la barre d'avancement et à la prochaine action, lus dans les données réelles.
-- Rien n'est enregistré ici : aucune seconde source de vérité. Aucun montant n'est renvoyé.
CREATE FUNCTION public.case_facts(p_cases uuid[]) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_object_agg(c.id, jsonb_build_object(
    'reception', CASE WHEN EXISTS(SELECT 1 FROM public.inspections i WHERE i.case_id = c.id AND i.kind = 'reception' AND i.status = 'signe') THEN 'signe'
      WHEN c.reception_waived_at IS NOT NULL THEN 'dispense'
      WHEN EXISTS(SELECT 1 FROM public.inspections i WHERE i.case_id = c.id AND i.kind = 'reception' AND i.status = 'brouillon') THEN 'brouillon' ELSE 'aucun' END,
    'exit', CASE WHEN EXISTS(SELECT 1 FROM public.inspections i WHERE i.case_id = c.id AND i.kind = 'restitution' AND i.status = 'signe') THEN 'signe'
      WHEN EXISTS(SELECT 1 FROM public.inspections i WHERE i.case_id = c.id AND i.kind = 'restitution' AND i.status = 'brouillon') THEN 'brouillon' ELSE 'aucun' END,
    'quote', (SELECT CASE WHEN public.is_office() THEN jsonb_build_object('id', q.id, 'number', q.number, 'status', q.status) ELSE jsonb_build_object('status', q.status) END
      FROM public.quotes q WHERE q.case_id = c.id
      ORDER BY array_position(ARRAY['Envoyé', 'Brouillon', 'Accepté', 'Facturé', 'Refusé'], q.status), q.created_at DESC LIMIT 1),
    'declined', public.quote_declined(c.id),
    'parts', (SELECT jsonb_build_object('to_validate', count(*) FILTER (WHERE r.status = 'En validation'), 'to_order', count(*) FILTER (WHERE r.status IN ('Validée', 'À commander')),
        'waiting', count(*) FILTER (WHERE r.status IN ('Commandée', 'Partiellement reçue')), 'available', count(*) FILTER (WHERE r.status IN ('Reçue', 'Réservée')))
      FROM public.part_requests r JOIN public.tasks t ON t.id = r.task_id WHERE t.case_id = c.id),
    'billing', CASE WHEN public.is_supervisor() THEN (SELECT jsonb_build_object('invoices', (s->>'invoices')::integer, 'to_invoice', (s->>'missing')::boolean OR (s->>'uninvoiced')::numeric > 0,
        'unpaid', (s->>'customer_due')::numeric > 0, 'insurance_pending', (s->>'insurance_due')::numeric > 0, 'drafts', (s->>'drafts')::integer, 'confirmed', public.billing_confirmed(c.id))
      FROM public.billing_state(c.id) s) END)), '{}')
  FROM public.cases c WHERE auth.uid() IS NOT NULL AND c.id = ANY (p_cases[1:500]) AND public.can_read_case(c.id)
$$;
REVOKE ALL ON FUNCTION public.case_facts(uuid[]) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.case_facts(uuid[]) TO authenticated;
