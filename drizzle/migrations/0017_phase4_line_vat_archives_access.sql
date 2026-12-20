-- Phase 4 : TVA par ligne, archives PDF, durcissement des accès.
CREATE OR REPLACE FUNCTION public.document_ttc(p_lines jsonb, p_vat numeric) RETURNS numeric
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT coalesce(sum(g.ht + round(g.ht * g.rate / 100, 2)), 0)
  FROM (
    SELECT coalesce((l->>'vat_rate')::numeric, p_vat) AS rate,
           sum(round((l->>'qty')::numeric * (l->>'unit_price')::numeric, 2)) AS ht
    FROM jsonb_array_elements(p_lines) l GROUP BY 1
  ) g
$$;
REVOKE EXECUTE ON FUNCTION public.document_ttc(jsonb, numeric) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.document_ttc(jsonb, numeric) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.quote_action(p_action text, p_id uuid, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE q public.quotes; c public.cases; result uuid; missing text[];
BEGIN
  IF NOT public.is_office() THEN RAISE EXCEPTION 'Accès réservé à l''accueil et au responsable'; END IF;
  IF p_action = 'save' THEN
    IF length(trim(coalesce(p_data->>'customer_name','')))=0 THEN RAISE EXCEPTION 'Renseignez le client'; END IF;
    IF jsonb_typeof(p_data->'lines')<>'array' OR jsonb_array_length(p_data->'lines')=0 THEN RAISE EXCEPTION 'Ajoutez au moins une ligne'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'lines') l WHERE length(trim(coalesce(l->>'label','')))=0 OR (l->>'qty')::numeric<=0 OR (l->>'unit_price')::numeric<0) THEN RAISE EXCEPTION 'Ligne de devis invalide'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_data->'lines') l WHERE l ? 'vat_rate' AND (jsonb_typeof(l->'vat_rate')<>'number' OR (l->>'vat_rate')::numeric<0 OR (l->>'vat_rate')::numeric>100)) THEN RAISE EXCEPTION 'Taux de TVA invalide'; END IF;
    IF p_id IS NULL THEN
      SELECT * INTO c FROM public.cases WHERE id=(p_data->>'case_id')::uuid;
      IF NOT FOUND THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
      INSERT INTO public.quotes(case_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,created_by)
      VALUES(c.id,p_data->>'customer_name',coalesce(p_data->>'customer_email',''),coalesce(p_data->>'customer_address',''),c.brand||' '||c.model||' · '||c.plate,p_data->'lines',coalesce((p_data->>'vat_rate')::numeric,20),auth.uid()) RETURNING id INTO result;
      INSERT INTO public.events(case_id,actor_id,title) SELECT c.id,auth.uid(),'Devis créé · '||number FROM public.quotes WHERE id=result;
      RETURN result;
    END IF;
    SELECT * INTO q FROM public.quotes WHERE id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Devis introuvable'; END IF;
    IF q.status<>'Brouillon' THEN RAISE EXCEPTION 'Seul un devis en brouillon est modifiable'; END IF;
    UPDATE public.quotes SET customer_name=p_data->>'customer_name',customer_email=coalesce(p_data->>'customer_email',''),customer_address=coalesce(p_data->>'customer_address',''),lines=p_data->'lines',vat_rate=coalesce((p_data->>'vat_rate')::numeric,20) WHERE id=q.id;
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
    INSERT INTO public.invoices(quote_id,case_id,customer_name,customer_email,customer_address,vehicle,lines,vat_rate,issued_by,issuer)
    SELECT q.id,q.case_id,q.customer_name,q.customer_email,q.customer_address,q.vehicle,q.lines,q.vat_rate,auth.uid(),to_jsonb(cs)
    FROM public.company_settings cs WHERE cs.id=1 RETURNING id INTO result;
    UPDATE public.quotes SET status='Facturé' WHERE id=q.id;
    INSERT INTO public.events(case_id,actor_id,title) SELECT q.case_id,auth.uid(),'Facture '||number||' émise depuis le devis '||q.number FROM public.invoices WHERE id=result;
    RETURN result;
  ELSE RAISE EXCEPTION 'Action inconnue'; END IF;
  RETURN q.id;
END $function$;

CREATE OR REPLACE FUNCTION public.save_invoice_payment(p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE result uuid; v_invoice uuid; v_amount numeric; v_day date; v_method text; v_ttc numeric; v_paid numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'Les règlements sont réservés au responsable'; END IF;
  BEGIN
    v_invoice := (p_data->>'invoice_id')::uuid;
    v_amount := round((p_data->>'amount')::numeric, 2);
    v_day := (p_data->>'paid_on')::date;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Facture, montant ou date invalide';
  END;
  v_method := coalesce(p_data->>'method', '');
  IF v_method NOT IN ('Carte','Virement','Chèque','Espèces','Assurance','Autre') THEN RAISE EXCEPTION 'Mode de règlement invalide'; END IF;
  IF v_amount IS NULL OR v_amount = 0 THEN RAISE EXCEPTION 'Montant du règlement invalide'; END IF;
  IF v_day IS NULL OR v_day > current_date + 1 THEN RAISE EXCEPTION 'Date du règlement invalide'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(v_invoice::text));
  SELECT public.document_ttc(i.lines, i.vat_rate) INTO v_ttc FROM public.invoices i WHERE i.id = v_invoice;
  IF v_ttc IS NULL THEN RAISE EXCEPTION 'Facture introuvable'; END IF;
  SELECT coalesce(sum(amount), 0) INTO v_paid FROM public.invoice_payments WHERE invoice_id = v_invoice;
  IF v_paid + v_amount > v_ttc THEN RAISE EXCEPTION 'Le total réglé dépasserait le montant TTC de la facture'; END IF;
  IF v_paid + v_amount < 0 THEN RAISE EXCEPTION 'La correction dépasse le montant déjà réglé'; END IF;
  INSERT INTO public.invoice_payments(invoice_id, amount, paid_on, method, note, created_by)
  VALUES (v_invoice, v_amount, v_day, v_method, left(coalesce(p_data->>'note', ''), 300), auth.uid()) RETURNING id INTO result;
  RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.profitability_report(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'La rentabilité est réservée au responsable'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 1100 THEN RAISE EXCEPTION 'Période invalide'; END IF;
  WITH labor_keys AS (
    SELECT DISTINCT service_key FROM public.service_rates WHERE pricing = 'Horaire' AND service_key <> 'Ingrédients'
  ), inv AS (
    SELECT i.case_id, (i.issued_at AT TIME ZONE 'Europe/Paris')::date AS d, l.kind, l.qty, round(l.qty * l.unit_price, 2) AS amount
    FROM public.invoices i
    CROSS JOIN LATERAL jsonb_to_recordset(i.lines) AS l(kind text, qty numeric, unit_price numeric)
    WHERE (i.issued_at AT TIME ZONE 'Europe/Paris')::date BETWEEN p_from AND p_to
  ), inv_case AS (
    SELECT case_id, to_char(max(d), 'YYYY-MM') AS month, sum(amount) AS invoiced_ht,
      coalesce(sum(amount) FILTER (WHERE kind IN (SELECT service_key FROM labor_keys)), 0) AS labor_ht,
      coalesce(sum(amount) FILTER (WHERE kind = 'Pièce'), 0) AS parts_ht,
      coalesce(sum(qty) FILTER (WHERE kind IN (SELECT service_key FROM labor_keys)), 0) AS billed_hours
    FROM inv GROUP BY case_id
  ), pend AS (
    SELECT q.case_id, sum(round(l.qty * l.unit_price, 2)) AS pending_ht,
      coalesce(sum(l.qty) FILTER (WHERE l.kind IN (SELECT service_key FROM labor_keys)), 0) AS pending_hours
    FROM public.quotes q
    CROSS JOIN LATERAL jsonb_to_recordset(q.lines) AS l(kind text, qty numeric, unit_price numeric)
    WHERE q.status = 'Accepté' GROUP BY q.case_id
  ), ids AS (
    SELECT case_id FROM inv_case UNION SELECT case_id FROM pend
  ), work AS (
    SELECT t.case_id, t.assignee_id, t.status, t.planned_minutes,
      t.worked_seconds + CASE WHEN t.timer_started_at IS NULL THEN 0 ELSE greatest(0, floor(extract(epoch FROM now() - t.timer_started_at)))::int END AS secs,
      (SELECT lc.hourly_cost FROM public.labor_costs lc
        WHERE lc.person_id = t.assignee_id
          AND lc.effective_from <= coalesce((t.planned_start AT TIME ZONE 'Europe/Paris')::date, c.entry_date)
        ORDER BY lc.effective_from DESC, lc.created_at DESC LIMIT 1) AS rate
    FROM public.tasks t JOIN public.cases c ON c.id = t.case_id
    WHERE t.case_id IN (SELECT case_id FROM ids)
  ), work_case AS (
    SELECT case_id, sum(secs) AS worked_seconds, sum(planned_minutes) AS planned_minutes,
      coalesce(sum(round(secs * rate / 3600, 2)), 0) AS labor_cost,
      coalesce(sum(secs) FILTER (WHERE rate IS NULL), 0) AS uncosted_seconds,
      count(*) FILTER (WHERE status = 'Terminée' AND secs = 0) AS untimed_tasks
    FROM work GROUP BY case_id
  ), parts_case AS (
    SELECT case_id, coalesce(sum(-quantity * unit_price), 0) AS parts_cost
    FROM public.stock_movements
    WHERE kind = 'consumption' AND case_id IN (SELECT case_id FROM ids) GROUP BY case_id
  ), days AS (
    SELECT d::date AS d, to_char(d, 'YYYY-MM') AS month
    FROM generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') AS d
  ), months AS (
    SELECT month, count(*) FILTER (WHERE extract(isodow FROM d) < 6) AS weekdays FROM days GROUP BY month
  )
  SELECT jsonb_build_object(
    'cases', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'case_id', c.id, 'plate', c.plate, 'vehicle', btrim(c.brand || ' ' || c.model), 'client', c.client_name,
        'month', ic.month,
        'invoiced_ht', coalesce(ic.invoiced_ht, 0), 'labor_ht', coalesce(ic.labor_ht, 0),
        'parts_ht', coalesce(ic.parts_ht, 0), 'billed_hours', coalesce(ic.billed_hours, 0),
        'pending_ht', coalesce(p.pending_ht, 0), 'pending_hours', coalesce(p.pending_hours, 0),
        'worked_seconds', coalesce(wc.worked_seconds, 0), 'planned_minutes', coalesce(wc.planned_minutes, 0),
        'labor_cost', coalesce(wc.labor_cost, 0), 'uncosted_seconds', coalesce(wc.uncosted_seconds, 0),
        'untimed_tasks', coalesce(wc.untimed_tasks, 0), 'parts_cost', round(coalesce(pc.parts_cost, 0), 2)
      ) ORDER BY ic.month DESC NULLS LAST, c.plate, c.id)
      FROM ids JOIN public.cases c ON c.id = ids.case_id
      LEFT JOIN inv_case ic ON ic.case_id = c.id LEFT JOIN pend p ON p.case_id = c.id
      LEFT JOIN work_case wc ON wc.case_id = c.id LEFT JOIN parts_case pc ON pc.case_id = c.id), '[]'::jsonb),
    'people', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'case_id', x.case_id, 'person_id', x.assignee_id, 'worked_seconds', x.worked_seconds,
        'cost', x.cost, 'uncosted_seconds', x.uncosted_seconds))
      FROM (SELECT case_id, assignee_id, sum(secs) AS worked_seconds,
              coalesce(sum(round(secs * rate / 3600, 2)), 0) AS cost,
              coalesce(sum(secs) FILTER (WHERE rate IS NULL), 0) AS uncosted_seconds
            FROM work WHERE assignee_id IS NOT NULL GROUP BY case_id, assignee_id) x), '[]'::jsonb),
    'monthly', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'month', m.month, 'weekdays', m.weekdays,
        'accepted_ht', (SELECT coalesce(sum(round(l.qty * l.unit_price, 2)), 0) FROM public.quotes q
            CROSS JOIN LATERAL jsonb_to_recordset(q.lines) AS l(qty numeric, unit_price numeric)
            WHERE q.status IN ('Accepté', 'Facturé') AND q.accepted_at IS NOT NULL
              AND (q.accepted_at AT TIME ZONE 'Europe/Paris')::date BETWEEN p_from AND p_to
              AND to_char(q.accepted_at AT TIME ZONE 'Europe/Paris', 'YYYY-MM') = m.month),
        'collected', (SELECT coalesce(sum(amount), 0) FROM public.invoice_payments ip
            WHERE ip.paid_on BETWEEN p_from AND p_to AND to_char(ip.paid_on, 'YYYY-MM') = m.month),
        'vehicles', (SELECT count(*) FROM public.cases c WHERE c.returned_at IS NOT NULL
              AND (c.returned_at AT TIME ZONE 'Europe/Paris')::date BETWEEN p_from AND p_to
              AND to_char(c.returned_at AT TIME ZONE 'Europe/Paris', 'YYYY-MM') = m.month),
        'planned_minutes', (SELECT coalesce(sum(t.planned_minutes), 0) FROM public.tasks t WHERE t.planned_start IS NOT NULL
              AND (t.planned_start AT TIME ZONE 'Europe/Paris')::date BETWEEN p_from AND p_to
              AND to_char(t.planned_start AT TIME ZONE 'Europe/Paris', 'YYYY-MM') = m.month),
        'absence_days', (SELECT count(*) FROM days d JOIN public.absences a ON d.d BETWEEN a.start_date AND a.end_date
            WHERE d.month = m.month AND extract(isodow FROM d.d) < 6
              AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = a.person_id AND ur.role = 'technicien'))
      ) ORDER BY m.month) FROM months m), '[]'::jsonb),
    'technicians', (SELECT count(*) FROM public.user_roles WHERE role = 'technicien'),
    'receivable', round(
      (SELECT coalesce(sum(public.document_ttc(i.lines, i.vat_rate)), 0) FROM public.invoices i)
      - (SELECT coalesce(sum(amount), 0) FROM public.invoice_payments), 2)
  ) INTO result;
  RETURN result;
END $function$;

-- Le stock détaillé suit désormais les droits de la personne connectée (accueil et responsable).
ALTER VIEW public.part_stock SET (security_invoker = true);
-- Le catalogue sans prix reste lisible par l'équipe seulement : un compte sans rôle ne voit plus rien.
CREATE OR REPLACE VIEW public.part_catalog AS
SELECT p.id,p.sku,p.name,p.category,p.oem_reference,p.aftermarket_reference,p.location,p.active,
  coalesce(s.on_hand,0) AS on_hand, coalesce(s.reserved,0) AS reserved, coalesce(s.on_hand,0)-coalesce(s.reserved,0) AS available
FROM public.parts p LEFT JOIN public.part_stock s ON s.part_id=p.id
WHERE (SELECT public.is_staff());

REVOKE EXECUTE ON FUNCTION public.company_missing_fields() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.tasks_timer() FROM public, anon, authenticated;

-- Originaux PDF : dépôt et lecture réservés à l'accueil et au responsable, jamais de remplacement ni de suppression.
CREATE POLICY archive_files_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id='archives' AND public.is_office());
CREATE POLICY archive_files_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='archives' AND public.is_office());
