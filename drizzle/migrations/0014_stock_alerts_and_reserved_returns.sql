CREATE OR REPLACE VIEW public.part_stock AS
SELECT p.id AS part_id,
  coalesce(SUM(CASE WHEN m.kind IN ('reception','consumption','return','adjustment') THEN m.quantity ELSE 0 END),0) AS on_hand,
  coalesce(-SUM(CASE WHEN m.kind IN ('reservation','release') THEN m.quantity ELSE 0 END),0) AS reserved,
  coalesce((SELECT SUM(GREATEST(l.quantity-l.received_quantity-l.returned_quantity,0)) FROM public.purchase_order_lines l JOIN public.purchase_orders o ON o.id=l.order_id WHERE l.part_id=p.id AND o.status IN ('Commandée','Expédiée','Partiellement réceptionnée','En retard')),0) AS ordered,
  coalesce(SUM(CASE WHEN m.kind IN ('reception','consumption','return','adjustment') THEN m.quantity ELSE 0 END),0) + coalesce(SUM(CASE WHEN m.kind IN ('reservation','release') THEN m.quantity ELSE 0 END),0) AS available,
  p.stock_min>0 AND coalesce(SUM(CASE WHEN m.kind IN ('reception','consumption','return','adjustment') THEN m.quantity ELSE 0 END),0) + coalesce(SUM(CASE WHEN m.kind IN ('reservation','release') THEN m.quantity ELSE 0 END),0) <= p.stock_min AS low_stock
FROM public.parts p
LEFT JOIN public.stock_movements m ON m.part_id=p.id
GROUP BY p.id;

CREATE OR REPLACE FUNCTION public.return_order_line(p_id uuid, p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE l public.purchase_order_lines; o public.purchase_orders; r public.part_requests; t public.tasks; qty numeric; physical numeric; reserved numeric; op text;
BEGIN
  IF NOT public.is_office() THEN RAISE EXCEPTION 'Retour réservé à l’accueil et au responsable'; END IF;
  op:=left(coalesce(p_data->>'operation_key',''),120);
  IF op='' THEN RAISE EXCEPTION 'Clé de retour manquante'; END IF;
  IF EXISTS(SELECT 1 FROM public.stock_movements WHERE operation_key=op) THEN RETURN p_id; END IF;
  SELECT * INTO l FROM public.purchase_order_lines WHERE id=p_id FOR UPDATE;
  IF l.id IS NULL THEN RAISE EXCEPTION 'Ligne introuvable'; END IF;
  qty:=(p_data->>'quantity')::numeric;
  IF qty<=0 OR qty>l.received_quantity-l.returned_quantity OR length(btrim(coalesce(p_data->>'note','')))=0 THEN RAISE EXCEPTION 'Quantité ou motif de retour invalide'; END IF;
  SELECT coalesce(on_hand,0) INTO physical FROM public.part_stock WHERE part_id=l.part_id;
  IF physical<qty THEN RAISE EXCEPTION 'Stock physique insuffisant pour ce retour'; END IF;
  SELECT * INTO o FROM public.purchase_orders WHERE id=l.order_id FOR UPDATE;
  IF l.request_id IS NOT NULL THEN
    SELECT * INTO r FROM public.part_requests WHERE id=l.request_id FOR UPDATE;
    SELECT * INTO t FROM public.tasks WHERE id=r.task_id;
    SELECT coalesce(-SUM(quantity),0) INTO reserved FROM public.stock_movements WHERE request_id=r.id AND kind IN ('reservation','release');
    IF reserved<qty THEN RAISE EXCEPTION 'Réservation insuffisante : consommez ou annulez d’abord la demande'; END IF;
    INSERT INTO public.stock_movements(part_id,request_id,order_line_id,case_id,kind,quantity,note,operation_key,actor_id) VALUES(l.part_id,r.id,l.id,t.case_id,'release',qty,'Libération pour retour fournisseur',op||':release',auth.uid());
    UPDATE public.part_requests SET status=CASE WHEN l.received_quantity-l.returned_quantity=qty THEN 'Annulée' ELSE 'Partiellement reçue' END,updated_at=now() WHERE id=r.id;
  END IF;
  INSERT INTO public.stock_movements(part_id,request_id,order_line_id,case_id,kind,quantity,unit_price,note,operation_key,actor_id) VALUES(l.part_id,l.request_id,l.id,t.case_id,'return',-qty,coalesce(l.actual_unit_price,l.unit_price),left(btrim(p_data->>'note'),1000),op,auth.uid());
  UPDATE public.purchase_order_lines SET returned_quantity=returned_quantity+qty WHERE id=l.id;
  UPDATE public.purchase_orders SET status='Retournée',updated_at=now() WHERE id=o.id;
  IF t.id IS NOT NULL THEN
    INSERT INTO public.events(case_id,actor_id,title) VALUES(t.case_id,auth.uid(),'Retour fournisseur · '||qty||' × '||l.description||' · '||o.number);
    INSERT INTO public.notifications(case_id,recipient_id,title) VALUES(t.case_id,r.requested_by,'Pièce retournée au fournisseur · '||l.description);
  END IF;
  RETURN l.id;
END $$;
REVOKE EXECUTE ON FUNCTION public.return_order_line(uuid,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.return_order_line(uuid,jsonb) TO authenticated,service_role;