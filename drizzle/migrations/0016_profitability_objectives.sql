CREATE TABLE public.labor_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  hourly_cost numeric NOT NULL CHECK (hourly_cost >= 0 AND hourly_cost <= 1000),
  effective_from date NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX labor_costs_person_idx ON public.labor_costs (person_id, effective_from DESC, created_at DESC);
GRANT SELECT ON public.labor_costs TO authenticated;
GRANT ALL ON public.labor_costs TO service_role;
ALTER TABLE public.labor_costs ENABLE ROW LEVEL SECURITY;
CREATE POLICY labor_costs_read ON public.labor_costs FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'responsable')));

CREATE TABLE public.fixed_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 120),
  monthly_amount numeric NOT NULL CHECK (monthly_amount >= 0 AND monthly_amount <= 10000000),
  start_month date NOT NULL,
  end_month date,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_month IS NULL OR end_month >= start_month)
);
GRANT SELECT ON public.fixed_costs TO authenticated;
GRANT ALL ON public.fixed_costs TO service_role;
ALTER TABLE public.fixed_costs ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixed_costs_read ON public.fixed_costs FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'responsable')));

CREATE TABLE public.invoice_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id),
  amount numeric NOT NULL CHECK (amount <> 0),
  paid_on date NOT NULL,
  method text NOT NULL CHECK (method IN ('Carte','Virement','Chèque','Espèces','Assurance','Autre')),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoice_payments_invoice_idx ON public.invoice_payments (invoice_id);
CREATE INDEX invoice_payments_paid_on_idx ON public.invoice_payments (paid_on);
GRANT SELECT ON public.invoice_payments TO authenticated;
GRANT ALL ON public.invoice_payments TO service_role;
ALTER TABLE public.invoice_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY invoice_payments_read ON public.invoice_payments FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'responsable')));

CREATE TABLE public.objectives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  metric text NOT NULL CHECK (metric IN ('revenue','margin','billed_hours','occupancy','vehicles')),
  period text NOT NULL CHECK (period IN ('month','year')),
  period_start date NOT NULL,
  target numeric NOT NULL CHECK (target >= 0 AND target <= 1000000000),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX objectives_lookup_idx ON public.objectives (period, period_start, metric, created_at DESC);
GRANT SELECT ON public.objectives TO authenticated;
GRANT ALL ON public.objectives TO service_role;
ALTER TABLE public.objectives ENABLE ROW LEVEL SECURITY;
CREATE POLICY objectives_read ON public.objectives FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'responsable')));

CREATE INDEX IF NOT EXISTS invoices_issued_at_idx ON public.invoices (issued_at);
CREATE INDEX IF NOT EXISTS stock_movements_case_kind_idx ON public.stock_movements (case_id, kind);

CREATE FUNCTION public.save_labor_cost(p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE result uuid; v_person uuid; v_cost numeric; v_from date;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'Les coûts salariés sont réservés au responsable'; END IF;
  BEGIN
    v_person := (p_data->>'person_id')::uuid;
    v_cost := (p_data->>'hourly_cost')::numeric;
    v_from := (p_data->>'effective_from')::date;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Salarié, coût ou date invalide';
  END;
  IF v_person IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_person) THEN RAISE EXCEPTION 'Salarié introuvable'; END IF;
  IF v_cost IS NULL OR v_cost < 0 OR v_cost > 1000 THEN RAISE EXCEPTION 'Coût horaire invalide'; END IF;
  IF v_from IS NULL THEN RAISE EXCEPTION 'Renseignez la date d''effet'; END IF;
  INSERT INTO public.labor_costs(person_id, hourly_cost, effective_from, created_by)
  VALUES (v_person, round(v_cost, 2), v_from, auth.uid()) RETURNING id INTO result;
  RETURN result;
END $$;

CREATE FUNCTION public.save_fixed_cost(p_id uuid, p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE result uuid; v_label text; v_amount numeric; v_start date; v_end date;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'Les charges fixes sont réservées au responsable'; END IF;
  BEGIN
    v_end := date_trunc('month', nullif(p_data->>'end_month', '')::date)::date;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Mois de fin invalide';
  END;
  IF p_id IS NOT NULL THEN
    SELECT start_month INTO v_start FROM public.fixed_costs WHERE id = p_id;
    IF v_start IS NULL THEN RAISE EXCEPTION 'Charge introuvable'; END IF;
    IF v_end IS NOT NULL AND v_end < v_start THEN RAISE EXCEPTION 'Le mois de fin précède le mois de début'; END IF;
    UPDATE public.fixed_costs SET end_month = v_end WHERE id = p_id;
    RETURN p_id;
  END IF;
  v_label := btrim(coalesce(p_data->>'label', ''));
  IF length(v_label) = 0 OR length(v_label) > 120 THEN RAISE EXCEPTION 'Renseignez le libellé de la charge'; END IF;
  BEGIN
    v_amount := (p_data->>'monthly_amount')::numeric;
    v_start := date_trunc('month', (p_data->>'start_month')::date)::date;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Montant ou mois de début invalide';
  END;
  IF v_amount IS NULL OR v_amount < 0 OR v_amount > 10000000 THEN RAISE EXCEPTION 'Montant mensuel invalide'; END IF;
  IF v_start IS NULL THEN RAISE EXCEPTION 'Renseignez le mois de début'; END IF;
  IF v_end IS NOT NULL AND v_end < v_start THEN RAISE EXCEPTION 'Le mois de fin précède le mois de début'; END IF;
  INSERT INTO public.fixed_costs(label, monthly_amount, start_month, end_month, created_by)
  VALUES (v_label, round(v_amount, 2), v_start, v_end, auth.uid()) RETURNING id INTO result;
  RETURN result;
END $$;

CREATE FUNCTION public.save_invoice_payment(p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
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
  SELECT round(x.ht + round(x.ht * i.vat_rate / 100, 2), 2) INTO v_ttc
  FROM public.invoices i
  CROSS JOIN LATERAL (SELECT coalesce(sum(round(l.qty * l.unit_price, 2)), 0) ht FROM jsonb_to_recordset(i.lines) AS l(qty numeric, unit_price numeric)) x
  WHERE i.id = v_invoice;
  IF v_ttc IS NULL THEN RAISE EXCEPTION 'Facture introuvable'; END IF;
  SELECT coalesce(sum(amount), 0) INTO v_paid FROM public.invoice_payments WHERE invoice_id = v_invoice;
  IF v_paid + v_amount > v_ttc THEN RAISE EXCEPTION 'Le total réglé dépasserait le montant TTC de la facture'; END IF;
  IF v_paid + v_amount < 0 THEN RAISE EXCEPTION 'La correction dépasse le montant déjà réglé'; END IF;
  INSERT INTO public.invoice_payments(invoice_id, amount, paid_on, method, note, created_by)
  VALUES (v_invoice, v_amount, v_day, v_method, left(coalesce(p_data->>'note', ''), 300), auth.uid()) RETURNING id INTO result;
  RETURN result;
END $$;

CREATE FUNCTION public.save_objective(p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE result uuid; v_metric text; v_period text; v_start date; v_target numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'responsable') THEN RAISE EXCEPTION 'Les objectifs sont réservés au responsable'; END IF;
  v_metric := coalesce(p_data->>'metric', '');
  v_period := coalesce(p_data->>'period', '');
  IF v_metric NOT IN ('revenue','margin','billed_hours','occupancy','vehicles') THEN RAISE EXCEPTION 'Indicateur invalide'; END IF;
  IF v_period NOT IN ('month','year') THEN RAISE EXCEPTION 'Période invalide'; END IF;
  BEGIN
    v_start := date_trunc(v_period, (p_data->>'period_start')::date)::date;
    v_target := (p_data->>'target')::numeric;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'Date ou cible invalide';
  END;
  IF v_start IS NULL THEN RAISE EXCEPTION 'Renseignez la période'; END IF;
  IF v_target IS NULL OR v_target < 0 OR v_target > 1000000000 THEN RAISE EXCEPTION 'Cible invalide'; END IF;
  INSERT INTO public.objectives(metric, period, period_start, target, created_by)
  VALUES (v_metric, v_period, v_start, round(v_target, 2), auth.uid()) RETURNING id INTO result;
  RETURN result;
END $$;

CREATE FUNCTION public.profitability_report(p_from date, p_to date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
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
      (SELECT coalesce(sum(x.ht + round(x.ht * i.vat_rate / 100, 2)), 0) FROM public.invoices i
        CROSS JOIN LATERAL (SELECT coalesce(sum(round(l.qty * l.unit_price, 2)), 0) ht FROM jsonb_to_recordset(i.lines) AS l(qty numeric, unit_price numeric)) x)
      - (SELECT coalesce(sum(amount), 0) FROM public.invoice_payments), 2)
  ) INTO result;
  RETURN result;
END $$;

REVOKE EXECUTE ON FUNCTION public.save_labor_cost(jsonb) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.save_fixed_cost(uuid, jsonb) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.save_invoice_payment(jsonb) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.save_objective(jsonb) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.profitability_report(date, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.save_labor_cost(jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_fixed_cost(uuid, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_invoice_payment(jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_objective(jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.profitability_report(date, date) TO authenticated, service_role;