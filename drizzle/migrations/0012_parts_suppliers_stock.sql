CREATE TABLE public.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  address text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  contact_name text NOT NULL DEFAULT '',
  pricing_terms text NOT NULL DEFAULT '',
  payment_terms text NOT NULL DEFAULT '',
  delivery_terms text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.suppliers TO authenticated;
GRANT ALL ON public.suppliers TO service_role;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
CREATE POLICY suppliers_read ON public.suppliers FOR SELECT TO authenticated USING (public.is_office());

CREATE TABLE public.parts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text NOT NULL UNIQUE,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'Autre',
  oem_reference text NOT NULL DEFAULT '',
  aftermarket_reference text NOT NULL DEFAULT '',
  supplier_id uuid REFERENCES public.suppliers(id) ON DELETE SET NULL,
  location text NOT NULL DEFAULT '',
  purchase_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  sale_method text NOT NULL DEFAULT 'manual' CHECK (sale_method IN ('manual','coefficient','margin')),
  coefficient numeric(8,3) NOT NULL DEFAULT 1 CHECK (coefficient > 0),
  margin_rate numeric(5,2) NOT NULL DEFAULT 30 CHECK (margin_rate >= 0 AND margin_rate < 100),
  sale_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
  vat_rate numeric(5,2) NOT NULL DEFAULT 20 CHECK (vat_rate >= 0 AND vat_rate <= 100),
  stock_min numeric(12,3) NOT NULL DEFAULT 0 CHECK (stock_min >= 0),
  stock_max numeric(12,3) NOT NULL DEFAULT 0 CHECK (stock_max >= 0),
  delivery_days integer NOT NULL DEFAULT 0 CHECK (delivery_days >= 0 AND delivery_days <= 365),
  active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX parts_supplier_idx ON public.parts(supplier_id);
CREATE INDEX parts_references_idx ON public.parts(oem_reference, aftermarket_reference);
GRANT SELECT ON public.parts TO authenticated;
GRANT ALL ON public.parts TO service_role;
ALTER TABLE public.parts ENABLE ROW LEVEL SECURITY;
CREATE POLICY parts_read ON public.parts FOR SELECT TO authenticated USING (public.is_office());

CREATE TABLE public.part_price_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  category text NOT NULL DEFAULT '',
  supplier_id uuid REFERENCES public.suppliers(id) ON DELETE CASCADE,
  audience text NOT NULL DEFAULT '' CHECK (audience IN ('','Particulier','Professionnel','Assurance')),
  method text NOT NULL CHECK (method IN ('coefficient','margin')),
  value numeric(8,3) NOT NULL CHECK (value > 0),
  active boolean NOT NULL DEFAULT true,
  effective_from date NOT NULL DEFAULT current_date,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX part_price_rules_lookup_idx ON public.part_price_rules(category, supplier_id, audience, effective_from);
GRANT SELECT ON public.part_price_rules TO authenticated;
GRANT ALL ON public.part_price_rules TO service_role;
ALTER TABLE public.part_price_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY part_price_rules_read ON public.part_price_rules FOR SELECT TO authenticated USING (public.is_office());

CREATE TABLE public.part_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE RESTRICT,
  part_id uuid REFERENCES public.parts(id) ON DELETE SET NULL,
  designation text NOT NULL,
  oem_reference text NOT NULL DEFAULT '',
  aftermarket_reference text NOT NULL DEFAULT '',
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  photo_path text NOT NULL DEFAULT '',
  comment text NOT NULL DEFAULT '',
  urgent boolean NOT NULL DEFAULT false,
  blocking boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'En validation' CHECK (status IN ('En validation','Validée','Refusée','À commander','Réservée','Commandée','Partiellement reçue','Reçue','Utilisée','Annulée')),
  requested_by uuid NOT NULL,
  validated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX part_requests_task_idx ON public.part_requests(task_id);
CREATE INDEX part_requests_part_idx ON public.part_requests(part_id);
CREATE INDEX part_requests_requester_idx ON public.part_requests(requested_by, created_at DESC);
CREATE INDEX part_requests_status_idx ON public.part_requests(status, created_at DESC);
GRANT SELECT ON public.part_requests TO authenticated;
GRANT ALL ON public.part_requests TO service_role;
ALTER TABLE public.part_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY part_requests_read ON public.part_requests FOR SELECT TO authenticated USING (
  public.is_office() OR requested_by = auth.uid() OR EXISTS (SELECT 1 FROM public.tasks t WHERE t.id = task_id AND t.assignee_id = auth.uid())
);

CREATE SEQUENCE public.purchase_order_seq START 1;
CREATE TABLE public.purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL UNIQUE,
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'À commander' CHECK (status IN ('À commander','Commandée','Expédiée','Partiellement réceptionnée','Réceptionnée','En retard','Retournée','Avoir en attente','Avoir reçu')),
  delivery_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  expected_date date,
  ordered_at timestamptz,
  notes text NOT NULL DEFAULT '',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_orders_supplier_idx ON public.purchase_orders(supplier_id, created_at DESC);
CREATE INDEX purchase_orders_status_idx ON public.purchase_orders(status, expected_date);
GRANT SELECT ON public.purchase_orders TO authenticated;
GRANT ALL ON public.purchase_orders TO service_role;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY purchase_orders_read ON public.purchase_orders FOR SELECT TO authenticated USING (public.is_office());

CREATE TABLE public.purchase_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE,
  request_id uuid REFERENCES public.part_requests(id) ON DELETE RESTRICT,
  part_id uuid NOT NULL REFERENCES public.parts(id) ON DELETE RESTRICT,
  description text NOT NULL,
  reference text NOT NULL DEFAULT '',
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  received_quantity numeric(12,3) NOT NULL DEFAULT 0 CHECK (received_quantity >= 0),
  returned_quantity numeric(12,3) NOT NULL DEFAULT 0 CHECK (returned_quantity >= 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  sale_price numeric(12,2) NOT NULL CHECK (sale_price >= 0),
  discount_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (discount_rate >= 0 AND discount_rate <= 100),
  actual_unit_price numeric(12,2) CHECK (actual_unit_price >= 0),
  reference_checked boolean NOT NULL DEFAULT false,
  quantity_checked boolean NOT NULL DEFAULT false,
  conforming boolean NOT NULL DEFAULT false,
  delivery_note_path text NOT NULL DEFAULT '',
  invoice_path text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT purchase_order_line_quantities CHECK (received_quantity <= quantity AND returned_quantity <= received_quantity)
);
CREATE UNIQUE INDEX purchase_order_one_request_idx ON public.purchase_order_lines(request_id) WHERE request_id IS NOT NULL;
CREATE INDEX purchase_order_lines_order_idx ON public.purchase_order_lines(order_id);
CREATE INDEX purchase_order_lines_part_idx ON public.purchase_order_lines(part_id);
CREATE INDEX purchase_order_lines_request_idx ON public.purchase_order_lines(request_id);
GRANT SELECT ON public.purchase_order_lines TO authenticated;
GRANT ALL ON public.purchase_order_lines TO service_role;
ALTER TABLE public.purchase_order_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY purchase_order_lines_read ON public.purchase_order_lines FOR SELECT TO authenticated USING (
  public.is_office() AND EXISTS (SELECT 1 FROM public.purchase_orders o WHERE o.id = order_id)
);

CREATE TABLE public.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id uuid NOT NULL REFERENCES public.parts(id) ON DELETE RESTRICT,
  request_id uuid REFERENCES public.part_requests(id) ON DELETE RESTRICT,
  order_line_id uuid REFERENCES public.purchase_order_lines(id) ON DELETE RESTRICT,
  case_id uuid REFERENCES public.cases(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('reception','reservation','release','consumption','return','adjustment')),
  quantity numeric(12,3) NOT NULL CHECK (quantity <> 0),
  unit_price numeric(12,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  note text NOT NULL DEFAULT '',
  operation_key text UNIQUE,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_movements_part_idx ON public.stock_movements(part_id, created_at DESC);
CREATE INDEX stock_movements_request_idx ON public.stock_movements(request_id);
CREATE INDEX stock_movements_order_line_idx ON public.stock_movements(order_line_id);
CREATE INDEX stock_movements_case_idx ON public.stock_movements(case_id);
GRANT SELECT ON public.stock_movements TO authenticated;
GRANT ALL ON public.stock_movements TO service_role;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
CREATE POLICY stock_movements_read ON public.stock_movements FOR SELECT TO authenticated USING (public.is_office());

CREATE VIEW public.part_stock AS
SELECT p.id AS part_id,
  coalesce(SUM(CASE WHEN m.kind IN ('reception','consumption','return','adjustment') THEN m.quantity ELSE 0 END),0) AS on_hand,
  coalesce(-SUM(CASE WHEN m.kind IN ('reservation','release') THEN m.quantity ELSE 0 END),0) AS reserved,
  coalesce((SELECT SUM(GREATEST(l.quantity-l.received_quantity-l.returned_quantity,0)) FROM public.purchase_order_lines l JOIN public.purchase_orders o ON o.id=l.order_id WHERE l.part_id=p.id AND o.status IN ('Commandée','Expédiée','Partiellement réceptionnée','En retard')),0) AS ordered
FROM public.parts p
LEFT JOIN public.stock_movements m ON m.part_id=p.id
GROUP BY p.id;
GRANT SELECT ON public.part_stock TO authenticated;
GRANT ALL ON public.part_stock TO service_role;

CREATE VIEW public.part_catalog AS
SELECT p.id, p.sku, p.name, p.category, p.oem_reference, p.aftermarket_reference, p.location, p.active,
  coalesce(s.on_hand,0) AS on_hand, coalesce(s.reserved,0) AS reserved,
  coalesce(s.on_hand,0)-coalesce(s.reserved,0) AS available
FROM public.parts p LEFT JOIN public.part_stock s ON s.part_id=p.id;
GRANT SELECT ON public.part_catalog TO authenticated;
GRANT ALL ON public.part_catalog TO service_role;

DROP POLICY files_insert ON storage.objects;
CREATE POLICY files_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id='dossiers' AND public.can_read_case(((storage.foldername(name))[1])::uuid)
);
CREATE POLICY purchase_files_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id='achats' AND public.is_office());
CREATE POLICY purchase_files_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='achats' AND public.is_office());

CREATE FUNCTION public.save_supplier(p_id uuid, p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE result uuid;
BEGIN
  IF NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'; END IF;
  IF length(btrim(coalesce(p_data->>'name','')))=0 OR length(p_data->>'name')>160 THEN RAISE EXCEPTION 'Raison sociale invalide'; END IF;
  IF coalesce(p_data->>'email','')<>'' AND position('@' IN p_data->>'email')=0 THEN RAISE EXCEPTION 'E-mail fournisseur invalide'; END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.suppliers(name,address,phone,email,contact_name,pricing_terms,payment_terms,delivery_terms,notes,active,created_by)
    VALUES(btrim(p_data->>'name'),left(coalesce(p_data->>'address',''),1000),left(coalesce(p_data->>'phone',''),40),left(coalesce(p_data->>'email',''),160),left(coalesce(p_data->>'contact_name',''),160),left(coalesce(p_data->>'pricing_terms',''),1000),left(coalesce(p_data->>'payment_terms',''),1000),left(coalesce(p_data->>'delivery_terms',''),1000),left(coalesce(p_data->>'notes',''),3000),coalesce((p_data->>'active')::boolean,true),auth.uid()) RETURNING id INTO result;
  ELSE
    UPDATE public.suppliers SET name=btrim(p_data->>'name'),address=left(coalesce(p_data->>'address',''),1000),phone=left(coalesce(p_data->>'phone',''),40),email=left(coalesce(p_data->>'email',''),160),contact_name=left(coalesce(p_data->>'contact_name',''),160),pricing_terms=left(coalesce(p_data->>'pricing_terms',''),1000),payment_terms=left(coalesce(p_data->>'payment_terms',''),1000),delivery_terms=left(coalesce(p_data->>'delivery_terms',''),1000),notes=left(coalesce(p_data->>'notes',''),3000),active=coalesce((p_data->>'active')::boolean,true),updated_at=now() WHERE id=p_id RETURNING id INTO result;
    IF result IS NULL THEN RAISE EXCEPTION 'Fournisseur introuvable'; END IF;
  END IF;
  RETURN result;
END $$;

CREATE FUNCTION public.save_part(p_id uuid, p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE result uuid; method text; purchase numeric; sale numeric; coeff numeric; margin numeric;
BEGIN
  IF NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'; END IF;
  IF length(btrim(coalesce(p_data->>'sku','')))=0 OR length(btrim(coalesce(p_data->>'name','')))=0 THEN RAISE EXCEPTION 'Référence et désignation obligatoires'; END IF;
  method:=coalesce(p_data->>'sale_method','manual');
  IF method NOT IN ('manual','coefficient','margin') THEN RAISE EXCEPTION 'Méthode de prix invalide'; END IF;
  purchase:=(p_data->>'purchase_price')::numeric; sale:=coalesce((p_data->>'sale_price')::numeric,0); coeff:=coalesce((p_data->>'coefficient')::numeric,1); margin:=coalesce((p_data->>'margin_rate')::numeric,30);
  IF purchase<0 OR sale<0 OR coeff<=0 OR margin<0 OR margin>=100 THEN RAISE EXCEPTION 'Prix ou coefficient invalide'; END IF;
  IF method='coefficient' THEN sale:=round(purchase*coeff,2); ELSIF method='margin' THEN sale:=round(purchase/(1-margin/100),2); END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.parts(sku,name,category,oem_reference,aftermarket_reference,supplier_id,location,purchase_price,sale_method,coefficient,margin_rate,sale_price,vat_rate,stock_min,stock_max,delivery_days,active,created_by)
    VALUES(upper(btrim(p_data->>'sku')),btrim(p_data->>'name'),left(coalesce(nullif(p_data->>'category',''),'Autre'),100),left(coalesce(p_data->>'oem_reference',''),120),left(coalesce(p_data->>'aftermarket_reference',''),120),nullif(p_data->>'supplier_id','')::uuid,left(coalesce(p_data->>'location',''),120),purchase,method,coeff,margin,sale,coalesce((p_data->>'vat_rate')::numeric,20),coalesce((p_data->>'stock_min')::numeric,0),coalesce((p_data->>'stock_max')::numeric,0),coalesce((p_data->>'delivery_days')::integer,0),coalesce((p_data->>'active')::boolean,true),auth.uid()) RETURNING id INTO result;
  ELSE
    UPDATE public.parts SET sku=upper(btrim(p_data->>'sku')),name=btrim(p_data->>'name'),category=left(coalesce(nullif(p_data->>'category',''),'Autre'),100),oem_reference=left(coalesce(p_data->>'oem_reference',''),120),aftermarket_reference=left(coalesce(p_data->>'aftermarket_reference',''),120),supplier_id=nullif(p_data->>'supplier_id','')::uuid,location=left(coalesce(p_data->>'location',''),120),purchase_price=purchase,sale_method=method,coefficient=coeff,margin_rate=margin,sale_price=sale,vat_rate=coalesce((p_data->>'vat_rate')::numeric,20),stock_min=coalesce((p_data->>'stock_min')::numeric,0),stock_max=coalesce((p_data->>'stock_max')::numeric,0),delivery_days=coalesce((p_data->>'delivery_days')::integer,0),active=coalesce((p_data->>'active')::boolean,true),updated_at=now() WHERE id=p_id RETURNING id INTO result;
    IF result IS NULL THEN RAISE EXCEPTION 'Pièce introuvable'; END IF;
  END IF;
  RETURN result;
EXCEPTION WHEN check_violation THEN RAISE EXCEPTION 'Valeur de stock, TVA ou prix invalide';
END $$;

CREATE FUNCTION public.save_part_price_rule(p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE result uuid; method text; val numeric;
BEGIN
  IF NOT public.has_role(auth.uid(),'responsable') THEN RAISE EXCEPTION 'Réservé au responsable'; END IF;
  IF length(btrim(coalesce(p_data->>'label','')))=0 THEN RAISE EXCEPTION 'Nom de la règle obligatoire'; END IF;
  method:=coalesce(p_data->>'method',''); val:=(p_data->>'value')::numeric;
  IF method NOT IN ('coefficient','margin') OR val<=0 OR (method='margin' AND val>=100) THEN RAISE EXCEPTION 'Coefficient ou taux de marque invalide'; END IF;
  IF coalesce(p_data->>'audience','') NOT IN ('','Particulier','Professionnel','Assurance') THEN RAISE EXCEPTION 'Type de client invalide'; END IF;
  INSERT INTO public.part_price_rules(label,category,supplier_id,audience,method,value,active,effective_from,created_by)
  VALUES(left(btrim(p_data->>'label'),160),left(coalesce(p_data->>'category',''),100),nullif(p_data->>'supplier_id','')::uuid,coalesce(p_data->>'audience',''),method,val,coalesce((p_data->>'active')::boolean,true),coalesce(nullif(p_data->>'effective_from','')::date,current_date),auth.uid()) RETURNING id INTO result;
  RETURN result;
END $$;

CREATE FUNCTION public.save_part_request(p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE t public.tasks; c public.cases; result uuid; qty numeric; designation text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_staff() THEN RAISE EXCEPTION 'Accès réservé à l’équipe'; END IF;
  SELECT * INTO t FROM public.tasks WHERE id=(p_data->>'task_id')::uuid;
  IF t.id IS NULL OR (NOT public.is_office() AND t.assignee_id IS DISTINCT FROM auth.uid()) THEN RAISE EXCEPTION 'Intervention non assignée'; END IF;
  SELECT * INTO c FROM public.cases WHERE id=t.case_id;
  IF c.returned_at IS NOT NULL THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
  designation:=btrim(coalesce(p_data->>'designation','')); qty:=(p_data->>'quantity')::numeric;
  IF designation='' OR qty<=0 OR qty>100000 THEN RAISE EXCEPTION 'Désignation ou quantité invalide'; END IF;
  INSERT INTO public.part_requests(task_id,part_id,designation,oem_reference,aftermarket_reference,quantity,photo_path,comment,urgent,blocking,requested_by)
  VALUES(t.id,nullif(p_data->>'part_id','')::uuid,left(designation,200),left(coalesce(p_data->>'oem_reference',''),120),left(coalesce(p_data->>'aftermarket_reference',''),120),qty,left(coalesce(p_data->>'photo_path',''),500),left(coalesce(p_data->>'comment',''),3000),coalesce((p_data->>'urgent')::boolean,false),coalesce((p_data->>'blocking')::boolean,false),auth.uid()) RETURNING id INTO result;
  IF coalesce((p_data->>'blocking')::boolean,false) THEN UPDATE public.tasks SET status='En attente de pièces',part=designation WHERE id=t.id; END IF;
  INSERT INTO public.notifications(case_id,title) VALUES(c.id,'Demande de pièce à valider · '||designation||' · '||c.plate);
  INSERT INTO public.events(case_id,actor_id,title) VALUES(c.id,auth.uid(),'Demande de pièce · '||designation);
  RETURN result;
END $$;

CREATE FUNCTION public.part_request_action(p_id uuid, p_action text, p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE r public.part_requests; t public.tasks; reserved numeric; available numeric; op text;
BEGIN
  SELECT * INTO r FROM public.part_requests WHERE id=p_id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Demande introuvable'; END IF;
  SELECT * INTO t FROM public.tasks WHERE id=r.task_id;
  IF NOT public.is_office() AND (t.assignee_id IS DISTINCT FROM auth.uid() OR r.requested_by IS DISTINCT FROM auth.uid()) THEN RAISE EXCEPTION 'Demande non autorisée'; END IF;
  IF p_action IN ('validate','refuse','reserve') AND NOT public.is_office() THEN RAISE EXCEPTION 'Validation réservée à l’accueil et au responsable'; END IF;
  IF p_action='validate' THEN
    IF r.status<>'En validation' THEN RAISE EXCEPTION 'Cette demande ne peut plus être validée'; END IF;
    UPDATE public.part_requests SET status='Validée',validated_by=auth.uid(),updated_at=now() WHERE id=r.id;
  ELSIF p_action='refuse' THEN
    IF r.status<>'En validation' THEN RAISE EXCEPTION 'Cette demande ne peut plus être refusée'; END IF;
    UPDATE public.part_requests SET status='Refusée',validated_by=auth.uid(),updated_at=now() WHERE id=r.id;
  ELSIF p_action='cancel' THEN
    IF r.status IN ('Utilisée','Annulée','Commandée','Reçue','Partiellement reçue') THEN RAISE EXCEPTION 'Cette demande ne peut plus être annulée'; END IF;
    SELECT coalesce(-SUM(quantity),0) INTO reserved FROM public.stock_movements WHERE request_id=r.id AND kind IN ('reservation','release');
    IF reserved>0 THEN INSERT INTO public.stock_movements(part_id,request_id,case_id,kind,quantity,note,operation_key,actor_id) VALUES(r.part_id,r.id,t.case_id,'release',reserved,'Annulation de la réservation','cancel-release:'||r.id,auth.uid()); END IF;
    UPDATE public.part_requests SET status='Annulée',updated_at=now() WHERE id=r.id;
  ELSIF p_action='reserve' THEN
    IF r.status<>'Validée' OR r.part_id IS NULL THEN RAISE EXCEPTION 'Choisissez une pièce du catalogue avant la réservation'; END IF;
    SELECT coalesce(on_hand,0)-coalesce(reserved,0) INTO available FROM public.part_stock WHERE part_id=r.part_id;
    IF available<r.quantity THEN RAISE EXCEPTION 'Stock disponible insuffisant (% disponible)',available; END IF;
    INSERT INTO public.stock_movements(part_id,request_id,case_id,kind,quantity,note,operation_key,actor_id) VALUES(r.part_id,r.id,t.case_id,'reservation',-r.quantity,'Réservation pour intervention','reserve:'||r.id,auth.uid());
    UPDATE public.part_requests SET status='Réservée',updated_at=now() WHERE id=r.id;
  ELSIF p_action='consume' THEN
    IF r.status NOT IN ('Réservée','Reçue') THEN RAISE EXCEPTION 'La pièce doit être réservée ou reçue'; END IF;
    op:=left(coalesce(p_data->>'operation_key',gen_random_uuid()::text),120);
    IF EXISTS(SELECT 1 FROM public.stock_movements WHERE operation_key=op||':consumption') THEN RETURN r.id; END IF;
    SELECT coalesce(-SUM(quantity),0) INTO reserved FROM public.stock_movements WHERE request_id=r.id AND kind IN ('reservation','release');
    IF reserved<r.quantity THEN RAISE EXCEPTION 'Réservation insuffisante pour cette consommation'; END IF;
    INSERT INTO public.stock_movements(part_id,request_id,case_id,kind,quantity,note,operation_key,actor_id) VALUES(r.part_id,r.id,t.case_id,'release',r.quantity,'Consommation de la pièce réservée',op||':release',auth.uid()),(r.part_id,r.id,t.case_id,'consumption',-r.quantity,'Pièce consommée sur le dossier',op||':consumption',auth.uid());
    UPDATE public.part_requests SET status='Utilisée',updated_at=now() WHERE id=r.id;
    INSERT INTO public.events(case_id,actor_id,title) VALUES(t.case_id,auth.uid(),'Pièce consommée · '||r.designation);
  ELSE RAISE EXCEPTION 'Action de demande inconnue'; END IF;
  INSERT INTO public.notifications(case_id,recipient_id,title) VALUES(t.case_id,r.requested_by,'Demande de pièce · '||(SELECT status FROM public.part_requests WHERE id=r.id)||' · '||r.designation);
  RETURN r.id;
END $$;

CREATE FUNCTION public.create_purchase_order(p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE result uuid; line jsonb; r public.part_requests; seq bigint; qty numeric; price numeric; sale numeric; discount numeric;
BEGIN
  IF NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'; END IF;
  IF nullif(p_data->>'supplier_id','')::uuid IS NULL THEN RAISE EXCEPTION 'Fournisseur obligatoire'; END IF;
  IF jsonb_typeof(p_data->'lines')<>'array' OR jsonb_array_length(p_data->'lines')=0 OR jsonb_array_length(p_data->'lines')>50 THEN RAISE EXCEPTION 'Ajoutez entre 1 et 50 lignes'; END IF;
  seq:=nextval('public.purchase_order_seq');
  INSERT INTO public.purchase_orders(number,supplier_id,delivery_fee,expected_date,notes,created_by)
  VALUES('BC-'||to_char(current_date,'YYYY')||'-'||lpad(seq::text,6,'0'),(p_data->>'supplier_id')::uuid,coalesce((p_data->>'delivery_fee')::numeric,0),nullif(p_data->>'expected_date','')::date,left(coalesce(p_data->>'notes',''),3000),auth.uid()) RETURNING id INTO result;
  FOR line IN SELECT * FROM jsonb_array_elements(p_data->'lines') LOOP
    qty:=(line->>'quantity')::numeric; price:=(line->>'unit_price')::numeric; sale:=(line->>'sale_price')::numeric; discount:=coalesce((line->>'discount_rate')::numeric,0);
    IF qty<=0 OR price<0 OR sale<0 OR discount<0 OR discount>100 OR nullif(line->>'part_id','')::uuid IS NULL OR btrim(coalesce(line->>'description',''))='' THEN RAISE EXCEPTION 'Ligne de commande invalide'; END IF;
    IF nullif(line->>'request_id','') IS NOT NULL THEN
      SELECT * INTO r FROM public.part_requests WHERE id=(line->>'request_id')::uuid FOR UPDATE;
      IF r.id IS NULL OR r.status<>'Validée' THEN RAISE EXCEPTION 'La demande doit être validée et non déjà commandée'; END IF;
    END IF;
    INSERT INTO public.purchase_order_lines(order_id,request_id,part_id,description,reference,quantity,unit_price,sale_price,discount_rate)
    VALUES(result,nullif(line->>'request_id','')::uuid,(line->>'part_id')::uuid,left(btrim(line->>'description'),200),left(coalesce(line->>'reference',''),120),qty,price,sale,discount);
    IF r.id IS NOT NULL THEN UPDATE public.part_requests SET status='À commander',updated_at=now() WHERE id=r.id; r.id:=NULL; END IF;
  END LOOP;
  RETURN result;
END $$;

CREATE FUNCTION public.update_purchase_order(p_id uuid, p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE o public.purchase_orders; new_status text;
BEGIN
  IF NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'; END IF;
  SELECT * INTO o FROM public.purchase_orders WHERE id=p_id FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'Commande introuvable'; END IF;
  new_status:=coalesce(p_data->>'status',o.status);
  IF new_status NOT IN ('À commander','Commandée','Expédiée','Partiellement réceptionnée','Réceptionnée','En retard','Retournée','Avoir en attente','Avoir reçu') THEN RAISE EXCEPTION 'Statut de commande invalide'; END IF;
  UPDATE public.purchase_orders SET status=new_status,expected_date=coalesce(nullif(p_data->>'expected_date','')::date,expected_date),ordered_at=CASE WHEN new_status='Commandée' THEN coalesce(ordered_at,now()) ELSE ordered_at END,updated_at=now() WHERE id=o.id;
  IF new_status='Commandée' THEN
    UPDATE public.part_requests r SET status='Commandée',updated_at=now() FROM public.purchase_order_lines l WHERE l.request_id=r.id AND l.order_id=o.id AND r.status IN ('À commander','Validée');
    INSERT INTO public.notifications(case_id,recipient_id,title) SELECT t.case_id,r.requested_by,'Pièce commandée · '||r.designation||' · '||o.number FROM public.part_requests r JOIN public.tasks t ON t.id=r.task_id JOIN public.purchase_order_lines l ON l.request_id=r.id WHERE l.order_id=o.id;
  END IF;
  RETURN o.id;
END $$;

CREATE FUNCTION public.receive_order_line(p_id uuid, p_data jsonb) RETURNS uuid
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
  IF qty<=0 OR qty>l.quantity-l.received_quantity-l.returned_quantity OR actual<0 THEN RAISE EXCEPTION 'Quantité ou prix d’achat réel invalide'; END IF;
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
  UPDATE public.purchase_orders o2 SET status=CASE WHEN NOT EXISTS(SELECT 1 FROM public.purchase_order_lines x WHERE x.order_id=o2.id AND x.received_quantity+x.returned_quantity<x.quantity) THEN 'Réceptionnée' ELSE 'Partiellement réceptionnée' END,updated_at=now() WHERE o2.id=o.id;
  RETURN l.id;
END $$;

CREATE FUNCTION public.return_order_line(p_id uuid, p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE l public.purchase_order_lines; o public.purchase_orders; r public.part_requests; t public.tasks; qty numeric; available numeric; op text;
BEGIN
  IF NOT public.is_office() THEN RAISE EXCEPTION 'Retour réservé à l’accueil et au responsable'; END IF;
  op:=left(coalesce(p_data->>'operation_key',''),120);
  IF op='' THEN RAISE EXCEPTION 'Clé de retour manquante'; END IF;
  IF EXISTS(SELECT 1 FROM public.stock_movements WHERE operation_key=op) THEN RETURN p_id; END IF;
  SELECT * INTO l FROM public.purchase_order_lines WHERE id=p_id FOR UPDATE;
  IF l.id IS NULL THEN RAISE EXCEPTION 'Ligne introuvable'; END IF;
  qty:=(p_data->>'quantity')::numeric;
  IF qty<=0 OR qty>l.received_quantity-l.returned_quantity OR length(btrim(coalesce(p_data->>'note','')))=0 THEN RAISE EXCEPTION 'Quantité ou motif de retour invalide'; END IF;
  SELECT coalesce(on_hand,0)-coalesce(reserved,0) INTO available FROM public.part_stock WHERE part_id=l.part_id;
  IF available<qty THEN RAISE EXCEPTION 'Stock disponible insuffisant : libérez d’abord la réservation'; END IF;
  SELECT * INTO o FROM public.purchase_orders WHERE id=l.order_id FOR UPDATE;
  IF l.request_id IS NOT NULL THEN SELECT * INTO r FROM public.part_requests WHERE id=l.request_id; SELECT * INTO t FROM public.tasks WHERE id=r.task_id; END IF;
  INSERT INTO public.stock_movements(part_id,request_id,order_line_id,case_id,kind,quantity,unit_price,note,operation_key,actor_id) VALUES(l.part_id,l.request_id,l.id,t.case_id,'return',-qty,coalesce(l.actual_unit_price,l.unit_price),left(btrim(p_data->>'note'),1000),op,auth.uid());
  UPDATE public.purchase_order_lines SET returned_quantity=returned_quantity+qty WHERE id=l.id;
  UPDATE public.purchase_orders SET status='Retournée',updated_at=now() WHERE id=o.id;
  IF t.id IS NOT NULL THEN INSERT INTO public.events(case_id,actor_id,title) VALUES(t.case_id,auth.uid(),'Retour fournisseur · '||qty||' × '||l.description||' · '||o.number); END IF;
  RETURN l.id;
END $$;

CREATE FUNCTION public.adjust_stock(p_id uuid, p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE qty numeric; physical numeric; op text;
BEGIN
  IF NOT public.is_office() THEN RAISE EXCEPTION 'Stock réservé à l’accueil et au responsable'; END IF;
  qty:=(p_data->>'quantity')::numeric; op:=left(coalesce(p_data->>'operation_key',''),120);
  IF qty=0 OR op='' OR length(btrim(coalesce(p_data->>'note','')))=0 THEN RAISE EXCEPTION 'Quantité, motif ou clé d’ajustement invalide'; END IF;
  IF EXISTS(SELECT 1 FROM public.stock_movements WHERE operation_key=op) THEN RETURN p_id; END IF;
  SELECT coalesce(on_hand,0) INTO physical FROM public.part_stock WHERE part_id=p_id;
  IF physical+qty<0 THEN RAISE EXCEPTION 'Le stock physique ne peut pas devenir négatif'; END IF;
  INSERT INTO public.stock_movements(part_id,kind,quantity,unit_price,note,operation_key,actor_id) SELECT p.id,'adjustment',qty,p.purchase_price,left(btrim(p_data->>'note'),1000),op,auth.uid() FROM public.parts p WHERE p.id=p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pièce introuvable'; END IF;
  RETURN p_id;
END $$;

REVOKE EXECUTE ON FUNCTION public.save_supplier(uuid,jsonb),public.save_part(uuid,jsonb),public.save_part_price_rule(jsonb),public.save_part_request(jsonb),public.part_request_action(uuid,text,jsonb),public.create_purchase_order(jsonb),public.update_purchase_order(uuid,jsonb),public.receive_order_line(uuid,jsonb),public.return_order_line(uuid,jsonb),public.adjust_stock(uuid,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.save_supplier(uuid,jsonb),public.save_part(uuid,jsonb),public.save_part_price_rule(jsonb),public.save_part_request(jsonb),public.part_request_action(uuid,text,jsonb),public.create_purchase_order(jsonb),public.update_purchase_order(uuid,jsonb),public.receive_order_line(uuid,jsonb),public.return_order_line(uuid,jsonb),public.adjust_stock(uuid,jsonb) TO authenticated,service_role;