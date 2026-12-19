CREATE OR REPLACE VIEW public.part_stock AS
SELECT p.id AS part_id,
  coalesce(SUM(CASE WHEN m.kind IN ('reception','consumption','return','adjustment') THEN m.quantity ELSE 0 END),0) AS on_hand,
  coalesce(-SUM(CASE WHEN m.kind IN ('reservation','release') THEN m.quantity ELSE 0 END),0) AS reserved,
  coalesce((SELECT SUM(GREATEST(l.quantity-l.received_quantity,0)) FROM public.purchase_order_lines l JOIN public.purchase_orders o ON o.id=l.order_id WHERE l.part_id=p.id AND o.status IN ('Commandée','Expédiée','Partiellement réceptionnée','En retard')),0) AS ordered,
  coalesce(SUM(CASE WHEN m.kind IN ('reception','consumption','return','adjustment') THEN m.quantity ELSE 0 END),0) + coalesce(SUM(CASE WHEN m.kind IN ('reservation','release') THEN m.quantity ELSE 0 END),0) AS available,
  p.stock_min>0 AND coalesce(SUM(CASE WHEN m.kind IN ('reception','consumption','return','adjustment') THEN m.quantity ELSE 0 END),0) + coalesce(SUM(CASE WHEN m.kind IN ('reservation','release') THEN m.quantity ELSE 0 END),0) <= p.stock_min AS low_stock
FROM public.parts p
LEFT JOIN public.stock_movements m ON m.part_id=p.id
GROUP BY p.id;

CREATE OR REPLACE FUNCTION public.receive_order_line(p_id uuid, p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE l public.purchase_order_lines; o public.purchase_orders; r public.part_requests; t public.tasks; qty numeric; actual numeric; op text;
BEGIN
  IF NOT public.is_office() THEN RAISE EXCEPTION 'Réception réservée à l’accueil et au responsable'; END IF;
  op:=left(coalesce(p_data->>'operation_key',''),120);
  IF op='' THEN RAISE EXCEPTION 'Clé de réception manquante'; END IF;
  IF EXISTS(SELECT 1 FROM public.stock_movements WHERE operation_key=op) THEN RETURN p_id; END IF;
  SELECT * INTO l FROM public.purchase_order_lines WHERE id=p_id FOR UPDATE;
  IF l.id IS NULL THEN RAISE EXCEPTION 'Ligne de commande introuvable'; END IF;
  SELECT * INTO o FROM public.purchase_orders WHERE id=l.order_id FOR UPDATE;
  IF o.status NOT IN ('Commandée','Expédiée','Partiellement réceptionnée','En retard') THEN RAISE EXCEPTION 'Cette commande ne peut pas être réceptionnée'; END IF;
  qty:=(p_data->>'quantity')::numeric; actual:=(p_data->>'actual_unit_price')::numeric;
  IF qty<=0 OR qty>l.quantity-l.received_quantity OR actual<0 THEN RAISE EXCEPTION 'Quantité ou prix d’achat réel invalide'; END IF;
  IF NOT coalesce((p_data->>'reference_checked')::boolean,false) OR NOT coalesce((p_data->>'quantity_checked')::boolean,false) OR NOT coalesce((p_data->>'conforming')::boolean,false) THEN RAISE EXCEPTION 'Confirmez la référence, la quantité et la conformité'; END IF;
  IF r.id IS NULL AND l.request_id IS NOT NULL THEN SELECT * INTO r FROM public.part_requests WHERE id=l.request_id FOR UPDATE; END IF;
  IF r.id IS NOT NULL THEN SELECT * INTO t FROM public.tasks WHERE id=r.task_id; END IF;
  INSERT INTO public.stock_movements(part_id,request_id,order_line_id,case_id,kind,quantity,unit_price,note,operation_key,actor_id)
  VALUES(l.part_id,l.request_id,l.id,t.case_id,'reception',qty,actual,left(coalesce(p_data->>'note',''),1000),op,auth.uid());
  UPDATE public.purchase_order_lines SET received_quantity=received_quantity+qty,actual_unit_price=actual,reference_checked=true,quantity_checked=true,conforming=true,delivery_note_path=left(coalesce(p_data->>'delivery_note_path',delivery_note_path),500),invoice_path=left(coalesce(p_data->>'invoice_path',invoice_path),500) WHERE id=l.id;
  UPDATE public.parts SET purchase_price=actual,sale_price=CASE WHEN sale_method='coefficient' THEN round(actual*coefficient,2) WHEN sale_method='margin' THEN round(actual/(1-margin_rate/100),2) ELSE sale_price END,updated_at=now() WHERE id=l.part_id;
  IF r.id IS NOT NULL THEN
    INSERT INTO public.stock_movements(part_id,request_id,order_line_id,case_id,kind,quantity,note,operation_key,actor_id) VALUES(l.part_id,r.id,l.id,t.case_id,'reservation',-qty,'Pièce réceptionnée et réservée au dossier',op||':reservation',auth.uid());
    UPDATE public.part_requests SET status=CASE WHEN l.received_quantity+qty>=l.quantity THEN 'Reçue' ELSE 'Partiellement reçue' END,updated_at=now() WHERE id=r.id;
    INSERT INTO public.notifications(case_id,recipient_id,title) VALUES(t.case_id,r.requested_by,'Pièce disponible · '||r.designation),(t.case_id,NULL,'Réception fournisseur · '||r.designation||' · '||o.number);
    INSERT INTO public.events(case_id,actor_id,title) VALUES(t.case_id,auth.uid(),'Réception de '||qty||' × '||r.designation||' · '||o.number);
  END IF;
  UPDATE public.purchase_orders o2 SET status=CASE WHEN NOT EXISTS(SELECT 1 FROM public.purchase_order_lines x WHERE x.order_id=o2.id AND x.received_quantity<x.quantity) THEN 'Réceptionnée' ELSE 'Partiellement réceptionnée' END,updated_at=now() WHERE o2.id=o.id;
  RETURN l.id;
END $$;
REVOKE EXECUTE ON FUNCTION public.receive_order_line(uuid,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.receive_order_line(uuid,jsonb) TO authenticated,service_role;