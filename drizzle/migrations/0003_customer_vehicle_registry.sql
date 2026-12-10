CREATE TABLE public.customers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL DEFAULT 'Particulier' CHECK(kind IN ('Particulier','Professionnel','Flotte','Assurance')), name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200), email text NOT NULL DEFAULT '', phone text NOT NULL DEFAULT '', address text NOT NULL DEFAULT '', postal_code text NOT NULL DEFAULT '', city text NOT NULL DEFAULT '', company text NOT NULL DEFAULT '', siret text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.vehicles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES public.customers(id), plate text NOT NULL CHECK(length(trim(plate)) BETWEEN 1 AND 20), plate_key text GENERATED ALWAYS AS (regexp_replace(upper(plate),'[^A-Z0-9]','','g')) STORED UNIQUE, vin text NOT NULL DEFAULT '' CHECK(vin='' OR vin ~ '^[A-HJ-NPR-Z0-9]{17}$'), brand text NOT NULL CHECK(length(trim(brand)) BETWEEN 1 AND 100), model text NOT NULL CHECK(length(trim(model)) BETWEEN 1 AND 100), engine text NOT NULL DEFAULT '', mileage integer NOT NULL DEFAULT 0 CHECK(mileage>=0), first_registration date, notes text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cases ADD COLUMN vehicle_id uuid REFERENCES public.vehicles(id);
CREATE TABLE public.registry_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid REFERENCES public.customers(id), vehicle_id uuid REFERENCES public.vehicles(id), actor_id uuid, title text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX customers_name_idx ON public.customers(name);
CREATE INDEX vehicles_customer_idx ON public.vehicles(customer_id);
CREATE INDEX cases_vehicle_idx ON public.cases(vehicle_id,entry_date DESC);
CREATE INDEX registry_events_customer_idx ON public.registry_events(customer_id,created_at DESC);
CREATE INDEX registry_events_vehicle_idx ON public.registry_events(vehicle_id,created_at DESC);
GRANT SELECT ON public.customers,public.vehicles,public.registry_events TO authenticated;
GRANT ALL ON public.customers,public.vehicles,public.registry_events TO service_role;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registry_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY customers_office_read ON public.customers FOR SELECT TO authenticated USING((select public.is_office()));
CREATE POLICY vehicles_office_read ON public.vehicles FOR SELECT TO authenticated USING((select public.is_office()));
CREATE POLICY registry_events_office_read ON public.registry_events FOR SELECT TO authenticated USING((select public.is_office()));
CREATE FUNCTION public.save_customer(p_data jsonb,p_id uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE result uuid; BEGIN
 IF auth.uid() IS NULL OR NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'; END IF;
 IF p_id IS NULL THEN
 INSERT INTO public.customers(kind,name,email,phone,address,postal_code,city,company,siret,notes) VALUES(coalesce(p_data->>'kind','Particulier'),trim(p_data->>'name'),trim(coalesce(p_data->>'email','')),trim(coalesce(p_data->>'phone','')),coalesce(p_data->>'address',''),coalesce(p_data->>'postal_code',''),coalesce(p_data->>'city',''),coalesce(p_data->>'company',''),coalesce(p_data->>'siret',''),coalesce(p_data->>'notes','')) RETURNING id INTO result;
 ELSE
 UPDATE public.customers SET kind=coalesce(p_data->>'kind',kind),name=trim(coalesce(p_data->>'name',name)),email=trim(coalesce(p_data->>'email',email)),phone=trim(coalesce(p_data->>'phone',phone)),address=coalesce(p_data->>'address',address),postal_code=coalesce(p_data->>'postal_code',postal_code),city=coalesce(p_data->>'city',city),company=coalesce(p_data->>'company',company),siret=coalesce(p_data->>'siret',siret),notes=coalesce(p_data->>'notes',notes),updated_at=now() WHERE id=p_id RETURNING id INTO result;
 IF result IS NULL THEN RAISE EXCEPTION 'Client introuvable'; END IF;
 END IF;
 INSERT INTO public.registry_events(customer_id,actor_id,title) VALUES(result,auth.uid(),CASE WHEN p_id IS NULL THEN 'Fiche client créée' ELSE 'Fiche client modifiée' END);
 RETURN result;
END $$;
CREATE FUNCTION public.save_vehicle(p_data jsonb,p_id uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE result uuid; owner_id uuid; BEGIN
 IF auth.uid() IS NULL OR NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'; END IF;
 owner_id:=nullif(p_data->>'customer_id','')::uuid;
 IF owner_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.customers WHERE id=owner_id) THEN RAISE EXCEPTION 'Choisissez un client existant'; END IF;
 IF p_id IS NULL THEN
 INSERT INTO public.vehicles(customer_id,plate,vin,brand,model,engine,mileage,first_registration,notes) VALUES(owner_id,upper(trim(p_data->>'plate')),upper(trim(coalesce(p_data->>'vin',''))),trim(p_data->>'brand'),trim(p_data->>'model'),coalesce(p_data->>'engine',''),coalesce((p_data->>'mileage')::integer,0),nullif(p_data->>'first_registration','')::date,coalesce(p_data->>'notes','')) RETURNING id INTO result;
 ELSE
 UPDATE public.vehicles SET customer_id=owner_id,plate=upper(trim(p_data->>'plate')),vin=upper(trim(coalesce(p_data->>'vin',''))),brand=trim(p_data->>'brand'),model=trim(p_data->>'model'),engine=coalesce(p_data->>'engine',''),mileage=coalesce((p_data->>'mileage')::integer,0),first_registration=nullif(p_data->>'first_registration','')::date,notes=coalesce(p_data->>'notes',''),updated_at=now() WHERE id=p_id RETURNING id INTO result;
 IF result IS NULL THEN RAISE EXCEPTION 'Véhicule introuvable'; END IF;
 END IF;
 INSERT INTO public.registry_events(customer_id,vehicle_id,actor_id,title) VALUES(owner_id,result,auth.uid(),CASE WHEN p_id IS NULL THEN 'Fiche véhicule créée' ELSE 'Fiche véhicule modifiée' END);
 RETURN result;
END $$;
CREATE FUNCTION public.link_case_vehicle(p_case uuid,p_vehicle uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.cases; v public.vehicles; BEGIN
 IF auth.uid() IS NULL OR NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'; END IF;
 SELECT * INTO c FROM public.cases WHERE id=p_case FOR UPDATE;
 SELECT * INTO v FROM public.vehicles WHERE id=p_vehicle;
 IF c.id IS NULL OR v.id IS NULL THEN RAISE EXCEPTION 'Dossier ou véhicule introuvable'; END IF;
 IF regexp_replace(upper(c.plate),'[^A-Z0-9]','','g')<>v.plate_key THEN RAISE EXCEPTION 'Les immatriculations ne correspondent pas'; END IF;
 IF c.vehicle_id IS NOT NULL AND c.vehicle_id<>p_vehicle THEN RAISE EXCEPTION 'Ce dossier est déjà rattaché'; END IF;
 IF c.vehicle_id=p_vehicle THEN RETURN; END IF;
 UPDATE public.cases SET vehicle_id=p_vehicle WHERE id=p_case;
 INSERT INTO public.events(case_id,actor_id,title) VALUES(p_case,auth.uid(),'Dossier rattaché à la fiche véhicule');
 INSERT INTO public.registry_events(customer_id,vehicle_id,actor_id,title) VALUES(v.customer_id,v.id,auth.uid(),'Dossier rattaché · '||c.plate);
END $$;
CREATE FUNCTION public.create_vehicle_case(p_vehicle uuid,p_data jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v public.vehicles; owner_row public.customers; result uuid; BEGIN
 IF auth.uid() IS NULL OR NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil et au responsable'; END IF;
 SELECT * INTO v FROM public.vehicles WHERE id=p_vehicle;
 IF v.id IS NULL THEN RAISE EXCEPTION 'Véhicule introuvable'; END IF;
 SELECT * INTO owner_row FROM public.customers WHERE id=v.customer_id;
 result:=public.case_action('create',NULL,p_data||jsonb_build_object('plate',v.plate,'brand',v.brand,'model',v.model,'mileage',v.mileage,'client_name',owner_row.name,'phone',owner_row.phone));
 UPDATE public.cases SET vehicle_id=v.id WHERE id=result;
 INSERT INTO public.registry_events(customer_id,vehicle_id,actor_id,title) VALUES(owner_row.id,v.id,auth.uid(),'Nouvelle entrée à l’atelier');
 RETURN result;
END $$;
REVOKE EXECUTE ON FUNCTION public.save_customer(jsonb,uuid),public.save_vehicle(jsonb,uuid),public.link_case_vehicle(uuid,uuid),public.create_vehicle_case(uuid,jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.save_customer(jsonb,uuid),public.save_vehicle(jsonb,uuid),public.link_case_vehicle(uuid,uuid),public.create_vehicle_case(uuid,jsonb) TO authenticated,service_role;