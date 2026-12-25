-- Du devis accepté aux interventions, demandes de pièces hors catalogue, reprise après réception des pièces.
-- Ajouts uniquement.
CREATE FUNCTION pg_temp.patch(f regprocedure, old text, new text, n integer DEFAULT 1) RETURNS void LANGUAGE plpgsql AS $$
DECLARE src text := pg_get_functiondef(f); found integer := (length(src) - length(replace(src, old, ''))) / length(old);
BEGIN
  IF found <> n THEN RAISE EXCEPTION '% : passage trouvé % fois au lieu de % : %', f, found, n, left(old, 80); END IF;
  EXECUTE replace(src, old, new);
END $$;

/* Chaque ligne de main-d'œuvre n'est prévue que dans une seule intervention : la clé primaire empêche les doublons. */
CREATE TABLE public.task_quote_lines (
  quote_id uuid NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
  line integer NOT NULL CHECK (line >= 0),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (quote_id, line)
);
CREATE INDEX task_quote_lines_task_idx ON public.task_quote_lines(task_id);
ALTER TABLE public.task_quote_lines ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.task_quote_lines FROM PUBLIC, anon, authenticated;

/* Pièces, fournitures et remises ne sont pas des travaux. */
CREATE FUNCTION public.quote_line_type(p_kind text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN p_kind = 'Pièce' THEN 'piece' WHEN coalesce(p_kind, '') IN ('Autre', 'Remise', 'Ingrédients', '') THEN 'autre' ELSE 'travail' END
$$;

/* Lignes des devis acceptés, sans aucun prix : l'encadrement ne voit pas les montants. */
CREATE FUNCTION public.quote_work(p_case uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_supervisor() THEN RAISE EXCEPTION 'Réservé à l’accueil et à l’encadrement'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('quote_id', q.id, 'number', q.number, 'line', l.n - 1, 'type', public.quote_line_type(l.v->>'kind'), 'kind', l.v->>'kind',
      'label', l.v->>'label', 'qty', (l.v->>'qty')::numeric,
      'minutes', CASE WHEN public.quote_line_type(l.v->>'kind') = 'travail' AND (l.v->>'kind' IN ('T1','T2','T3','Peinture','Main-d’œuvre')
          OR EXISTS(SELECT 1 FROM public.service_rates r WHERE r.service_key = l.v->>'kind' AND r.pricing = 'Horaire')) THEN round((l.v->>'qty')::numeric * 60)::integer END,
      'task_id', (SELECT x.task_id FROM public.task_quote_lines x WHERE x.quote_id = q.id AND x.line = l.n - 1)) ORDER BY q.created_at, l.n), '[]')
    FROM public.quotes q CROSS JOIN LATERAL jsonb_array_elements(q.lines) WITH ORDINALITY l(v, n)
    WHERE q.case_id = p_case AND q.status IN ('Accepté', 'Facturé'));
END $$;

/* Création confirmée par l'encadrement. Une ligne déjà prévue est refusée ; tout est créé, ou rien. */
CREATE FUNCTION public.plan_quote_work(p_case uuid, p_items jsonb) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.cases; item jsonb; ln jsonb; v_task uuid; ids uuid[] := '{}'; pos integer := 0; v_after integer; v_data jsonb; made integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_lead() THEN RAISE EXCEPTION 'La création des interventions est réservée à l’administrateur et au chef d’atelier'; END IF;
  SELECT * INTO c FROM public.cases WHERE id = p_case FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
  IF c.returned_at IS NOT NULL THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Choisissez au moins une intervention'; END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    pos := pos + 1;
    IF jsonb_typeof(item->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(item->'lines') = 0 THEN RAISE EXCEPTION 'Chaque intervention doit reprendre au moins une ligne du devis'; END IF;
    v_task := nullif(item->>'task_id', '')::uuid;
    IF v_task IS NOT NULL THEN
      IF NOT EXISTS(SELECT 1 FROM public.tasks WHERE id = v_task AND case_id = c.id) THEN RAISE EXCEPTION 'Intervention introuvable dans ce dossier'; END IF;
    ELSE
      v_data := jsonb_strip_nulls(jsonb_build_object('title', item->'title', 'description', item->'description', 'category', item->'category', 'planned_minutes', item->'planned_minutes',
        'assignee_id', item->'assignee_id', 'member_ids', item->'member_ids', 'priority', item->'priority'));
      v_after := nullif(item->>'after', '')::integer;
      IF v_after IS NOT NULL THEN
        IF v_after < 1 OR v_after >= pos THEN RAISE EXCEPTION 'Ordre des travaux invalide'; END IF;
        v_data := v_data || jsonb_build_object('depends_on', jsonb_build_array(ids[v_after]));
      END IF;
      v_task := public.save_task(NULL, c.id, v_data);
      made := made + 1;
    END IF;
    ids := ids || v_task;
    FOR ln IN SELECT * FROM jsonb_array_elements(item->'lines') LOOP
      IF NOT EXISTS(SELECT 1 FROM public.quotes q WHERE q.id = (ln->>'quote_id')::uuid AND q.case_id = c.id AND q.status IN ('Accepté', 'Facturé')
          AND public.quote_line_type(q.lines->((ln->>'line')::integer)->>'kind') = 'travail' AND (ln->>'line')::integer >= 0) THEN
        RAISE EXCEPTION 'Cette ligne n’est pas un travail d’un devis accepté de ce dossier'; END IF;
      BEGIN
        INSERT INTO public.task_quote_lines(quote_id, line, task_id, created_by) VALUES ((ln->>'quote_id')::uuid, (ln->>'line')::integer, v_task, auth.uid());
      EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Une de ces lignes est déjà prévue dans une intervention. Rechargez le dossier.'; END;
    END LOOP;
  END LOOP;
  RETURN made;
END $$;

/* Pièce arrivée : l'intervention est prête à reprendre, sans démarrer le chronomètre. */
ALTER TABLE public.tasks ADD COLUMN ready_at timestamptz;
SELECT pg_temp.patch('public.tasks_timer()', 'NEW.finished_at := CASE WHEN NEW.status = ''Terminée'' THEN now() END;',
  'NEW.finished_at := CASE WHEN NEW.status = ''Terminée'' THEN now() END;
    IF NEW.ready_at IS NOT DISTINCT FROM OLD.ready_at THEN NEW.ready_at := NULL; END IF;');
-- Une attente déjà déclarée par le technicien garde son motif : une demande de pièce ne le remplace plus.
SELECT pg_temp.patch('public.save_part_request(jsonb)', 'SET status=''En attente de pièces'',part=designation WHERE id=t.id',
  'SET status=''En attente de pièces'',part=CASE WHEN status=''En attente de pièces'' AND block_reason<>'''' THEN part ELSE designation END WHERE id=t.id');

CREATE FUNCTION public.release_waiting_task() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.tasks; v_plate text; v_next text; v_wait text; label text;
BEGIN
  SELECT * INTO t FROM public.tasks WHERE id = NEW.task_id FOR UPDATE;
  IF t.id IS NULL OR t.status <> 'En attente de pièces' THEN RETURN NULL; END IF;
  -- Une pièce refusée ou annulée ne débloque que si une autre pièce bloquante est bien arrivée.
  IF NOT EXISTS(SELECT 1 FROM public.part_requests WHERE task_id = t.id AND blocking AND status IN ('Reçue','Réservée','Utilisée')) THEN RETURN NULL; END IF;
  SELECT plate INTO v_plate FROM public.cases WHERE id = t.case_id AND returned_at IS NULL;
  IF v_plate IS NULL THEN RETURN NULL; END IF;
  label := t.title || ' · ' || v_plate;
  SELECT designation INTO v_next FROM public.part_requests WHERE task_id = t.id AND blocking AND status IN ('En validation','Validée','À commander','Commandée','Partiellement reçue') ORDER BY created_at LIMIT 1;
  IF v_next IS NOT NULL THEN
    IF t.block_reason = '' AND t.part <> v_next THEN UPDATE public.tasks SET part = v_next WHERE id = t.id; END IF;
    RETURN NULL;
  END IF;
  IF t.block_reason <> '' AND t.part = left(t.block_reason, 300) THEN
    -- Attente déclarée à la main : rien ne prouve que la pièce reçue suffit, le technicien vérifie.
    PERFORM public.notify_people(t.case_id, t.id, 'info', 'Pièce arrivée, à vérifier avant reprise · ' || label, public.task_people(t.id));
  ELSIF t.block_reason <> '' THEN
    UPDATE public.tasks SET status = 'Bloquée', part = '', delivery_date = NULL WHERE id = t.id;
    INSERT INTO public.events(case_id, actor_id, title) VALUES (t.case_id, auth.uid(), t.title || ' · Pièces reçues, reste bloquée · ' || left(t.block_reason, 300));
    PERFORM public.notify_people(t.case_id, t.id, 'info', 'Pièces reçues, autre blocage en cours · ' || label, public.task_people(t.id));
  ELSE
    UPDATE public.tasks SET status = 'À faire', part = '', delivery_date = NULL, ready_at = now() WHERE id = t.id;
    SELECT string_agg(d.title, ', ') INTO v_wait FROM public.task_dependencies x JOIN public.tasks d ON d.id = x.depends_on WHERE x.task_id = t.id AND d.status <> 'Terminée';
    INSERT INTO public.events(case_id, actor_id, title) VALUES (t.case_id, auth.uid(), t.title || ' · Pièces reçues, prête à reprendre');
    PERFORM public.notify_people(t.case_id, t.id, 'info', CASE WHEN v_wait IS NULL THEN 'Pièces reçues, prête à reprendre · ' || label ELSE 'Pièces reçues, à reprendre après « ' || v_wait || ' » · ' || label END, public.task_people(t.id));
    IF t.assignee_id IS NULL THEN PERFORM public.notify_leads(t.case_id, t.id, 'info', 'Pièces reçues, intervention à affecter · ' || label); END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER part_requests_release AFTER UPDATE OF status ON public.part_requests FOR EACH ROW
  WHEN (NEW.blocking AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('Reçue','Réservée','Refusée','Annulée')) EXECUTE FUNCTION public.release_waiting_task();

/* Demande hors catalogue : associée à une référence existante, ou nouvelle référence créée dans la même opération. */
CREATE FUNCTION public.link_part_request(p_id uuid, p_data jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.part_requests; p public.parts; v_part uuid := nullif(p_data->>'part_id', '')::uuid; v_supplier uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'; END IF;
  SELECT * INTO r FROM public.part_requests WHERE id = p_id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Demande introuvable'; END IF;
  IF r.part_id IS NOT NULL OR r.status NOT IN ('En validation', 'Validée') THEN RAISE EXCEPTION 'Cette demande est déjà associée ou déjà traitée'; END IF;
  IF v_part IS NULL THEN
    v_supplier := nullif(p_data->>'supplier_id', '')::uuid;
    IF v_supplier IS NULL THEN
      IF btrim(coalesce(p_data->>'supplier_name', '')) = '' THEN RAISE EXCEPTION 'Choisissez un fournisseur'; END IF;
      v_supplier := public.save_supplier(NULL, jsonb_build_object('name', p_data->>'supplier_name'));
    END IF;
    BEGIN
      v_part := public.save_part(NULL, jsonb_build_object('sku', p_data->>'sku', 'name', coalesce(nullif(btrim(p_data->>'name'), ''), r.designation), 'category', p_data->>'category',
        'oem_reference', r.oem_reference, 'aftermarket_reference', r.aftermarket_reference, 'supplier_id', v_supplier,
        'purchase_price', coalesce((p_data->>'purchase_price')::numeric, 0), 'sale_price', coalesce((p_data->>'sale_price')::numeric, 0)));
    EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Cette référence existe déjà dans le catalogue : associez-la à la demande'; END;
  END IF;
  SELECT * INTO p FROM public.parts WHERE id = v_part;
  IF p.id IS NULL OR NOT p.active THEN RAISE EXCEPTION 'Pièce du catalogue introuvable'; END IF;
  UPDATE public.part_requests SET part_id = p.id, oem_reference = coalesce(nullif(oem_reference, ''), p.oem_reference),
    aftermarket_reference = coalesce(nullif(aftermarket_reference, ''), p.aftermarket_reference), updated_at = now() WHERE id = r.id;
  RETURN p.id;
END $$;

/* Livraison prévue des pièces d'un dossier, sans fournisseur ni prix : lisible aussi par le chef d'atelier et le technicien. */
CREATE FUNCTION public.case_part_deliveries(p_case uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_object_agg(r.id, d.v), '{}') FROM public.part_requests r JOIN public.tasks t ON t.id = r.task_id
    CROSS JOIN LATERAL (SELECT jsonb_build_object('expected', o.expected_date, 'received', l.received_quantity) v FROM public.purchase_order_lines l JOIN public.purchase_orders o ON o.id = l.order_id
      WHERE l.request_id = r.id ORDER BY l.created_at DESC LIMIT 1) d
  WHERE auth.uid() IS NOT NULL AND t.case_id = p_case AND public.can_read_case(p_case)
    AND (public.is_supervisor() OR r.requested_by = auth.uid() OR public.is_task_worker(t.id))
$$;

REVOKE ALL ON FUNCTION public.quote_line_type(text), public.quote_work(uuid), public.plan_quote_work(uuid,jsonb), public.release_waiting_task(), public.link_part_request(uuid,jsonb), public.case_part_deliveries(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.quote_work(uuid), public.plan_quote_work(uuid,jsonb), public.link_part_request(uuid,jsonb), public.case_part_deliveries(uuid) TO authenticated;
