CREATE TYPE public.app_role AS ENUM ('accueil','technicien','responsable');
CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, display_name text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.user_roles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, role public.app_role NOT NULL, UNIQUE(user_id,role));
GRANT SELECT,UPDATE ON public.profiles TO authenticated; GRANT SELECT ON public.user_roles TO authenticated; GRANT ALL ON public.profiles,public.user_roles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY; ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.has_role(u uuid,r public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=u AND role=r) $$;
REVOKE ALL ON FUNCTION public.has_role(uuid,public.app_role) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.has_role(uuid,public.app_role) TO authenticated,service_role;
CREATE FUNCTION public.is_staff() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid()) $$;
CREATE FUNCTION public.is_office() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role IN ('accueil','responsable')) $$;
REVOKE ALL ON FUNCTION public.is_staff(),public.is_office() FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.is_staff(),public.is_office() TO authenticated,service_role;
CREATE POLICY profiles_read ON public.profiles FOR SELECT TO authenticated USING(id=(select auth.uid()) OR (select public.is_staff()));
CREATE POLICY profiles_update ON public.profiles FOR UPDATE TO authenticated USING(id=(select auth.uid())) WITH CHECK(id=(select auth.uid()));
CREATE POLICY roles_read ON public.user_roles FOR SELECT TO authenticated USING(user_id=(select auth.uid()) OR (select public.has_role((select auth.uid()),'responsable')));
CREATE FUNCTION public.create_profile() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN INSERT INTO public.profiles(id,display_name) VALUES(NEW.id,coalesce(NEW.raw_user_meta_data->>'display_name','Collaborateur')); RETURN NEW; END $$;
CREATE TRIGGER create_staff_profile AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.create_profile();
CREATE TABLE public.cases (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), plate text NOT NULL CHECK(length(plate) BETWEEN 2 AND 20), brand text NOT NULL CHECK(length(brand) BETWEEN 1 AND 80), model text NOT NULL CHECK(length(model) BETWEEN 1 AND 80), mileage integer NOT NULL DEFAULT 0 CHECK(mileage>=0), entry_date date NOT NULL DEFAULT current_date, client_name text NOT NULL CHECK(length(client_name) BETWEEN 1 AND 120), phone text NOT NULL DEFAULT '' CHECK(length(phone)<=30), reason text NOT NULL DEFAULT '' CHECK(length(reason)<=2000), notes text NOT NULL DEFAULT '' CHECK(length(notes)<=5000), quote_reference text NOT NULL DEFAULT '', quote_validated_at timestamptz, quote_method text, quote_validated_by uuid, returned_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.tasks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE, title text NOT NULL CHECK(length(title) BETWEEN 1 AND 200), description text NOT NULL DEFAULT '' CHECK(length(description)<=2000), category text NOT NULL CHECK(category IN ('Carrosserie','Pare-brise','Mécanique')), assignee_id uuid REFERENCES public.profiles(id), status text NOT NULL DEFAULT 'À faire' CHECK(status IN ('À faire','En attente de pièces','En cours de réparation','Terminée')), part text NOT NULL DEFAULT '' CHECK(length(part)<=300), delivery_date date, notes text NOT NULL DEFAULT '' CHECK(length(notes)<=3000), created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX tasks_case_idx ON public.tasks(case_id); CREATE INDEX tasks_assignee_idx ON public.tasks(assignee_id); CREATE INDEX cases_plate_idx ON public.cases(plate); CREATE INDEX cases_entry_idx ON public.cases(entry_date DESC);
CREATE TABLE public.notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,recipient_id uuid, title text NOT NULL, read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,actor_id uuid,title text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.sms_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,body text NOT NULL,status text NOT NULL CHECK(status IN ('Test enregistré','Numéro manquant')),automatic boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX sms_one_automatic ON public.sms_logs(case_id) WHERE automatic;
CREATE INDEX notifications_case_idx ON public.notifications(case_id); CREATE INDEX notifications_recipient_idx ON public.notifications(recipient_id,created_at DESC); CREATE INDEX events_case_idx ON public.events(case_id,created_at DESC); CREATE INDEX sms_case_idx ON public.sms_logs(case_id);
GRANT SELECT ON public.cases,public.tasks,public.notifications,public.events,public.sms_logs TO authenticated; GRANT ALL ON public.cases,public.tasks,public.notifications,public.events,public.sms_logs TO service_role;
ALTER TABLE public.cases ENABLE ROW LEVEL SECURITY; ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY; ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY; ALTER TABLE public.events ENABLE ROW LEVEL SECURITY; ALTER TABLE public.sms_logs ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.can_read_case(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.is_office() OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c AND assignee_id=auth.uid() AND public.is_staff()) $$;
REVOKE ALL ON FUNCTION public.can_read_case(uuid) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.can_read_case(uuid) TO authenticated,service_role;
CREATE POLICY cases_read ON public.cases FOR SELECT TO authenticated USING(public.can_read_case(id));
CREATE POLICY tasks_read ON public.tasks FOR SELECT TO authenticated USING(public.can_read_case(case_id));
CREATE POLICY events_read ON public.events FOR SELECT TO authenticated USING(public.can_read_case(case_id));
CREATE POLICY sms_read ON public.sms_logs FOR SELECT TO authenticated USING((select public.is_office()));
CREATE POLICY notifications_read ON public.notifications FOR SELECT TO authenticated USING(recipient_id=(select auth.uid()) OR (recipient_id IS NULL AND (select public.is_office())));
CREATE FUNCTION public.case_action(p_action text,p_id uuid DEFAULT NULL,p_data jsonb DEFAULT '{}'::jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.cases; t public.tasks; result uuid; label text; n int;
BEGIN
IF auth.uid() IS NULL OR NOT public.is_staff() THEN RAISE EXCEPTION 'Accès réservé aux collaborateurs autorisés'; END IF;
IF p_action='create' THEN
 IF NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil'; END IF;
 INSERT INTO public.cases(plate,brand,model,mileage,entry_date,client_name,phone,reason,notes) VALUES(upper(trim(p_data->>'plate')),trim(p_data->>'brand'),trim(p_data->>'model'),coalesce((p_data->>'mileage')::int,0),coalesce((p_data->>'entry_date')::date,current_date),trim(p_data->>'client_name'),coalesce(p_data->>'phone',''),coalesce(p_data->>'reason',''),coalesce(p_data->>'notes','')) RETURNING id INTO result;
 label:='Véhicule enregistré à l’accueil';
ELSE
 IF p_action='task_status' THEN SELECT * INTO t FROM public.tasks WHERE id=p_id; p_id:=t.case_id; END IF;
 SELECT * INTO c FROM public.cases WHERE id=p_id FOR UPDATE;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Dossier introuvable'; END IF;
 result:=c.id;
 IF c.returned_at IS NOT NULL AND p_action<>'sms_retry' THEN RAISE EXCEPTION 'Dossier restitué'; END IF;
 IF p_action<>'task_status' AND NOT public.is_office() THEN RAISE EXCEPTION 'Réservé à l’accueil'; END IF;
 CASE p_action
 WHEN 'quote' THEN
  IF length(trim(coalesce(p_data->>'reference','')))=0 OR p_data->>'method' NOT IN ('Signature','Téléphone','E-mail','En personne') THEN RAISE EXCEPTION 'Validation incomplète'; END IF;
  UPDATE public.cases SET quote_reference=p_data->>'reference',quote_validated_at=now(),quote_method=p_data->>'method',quote_validated_by=auth.uid() WHERE id=c.id;
  label:='Devis validé par le client · '||(p_data->>'method');
 WHEN 'task_add' THEN
  IF c.quote_validated_at IS NULL THEN RAISE EXCEPTION 'Validez le devis avant les interventions'; END IF;
  INSERT INTO public.tasks(case_id,title,description,category,assignee_id) VALUES(c.id,p_data->>'title',coalesce(p_data->>'description',''),p_data->>'category',nullif(p_data->>'assignee_id','')::uuid);
  INSERT INTO public.notifications(case_id,recipient_id,title) VALUES(c.id,nullif(p_data->>'assignee_id','')::uuid,'Nouvelle intervention assignée · '||(p_data->>'title'));
  label:='Intervention ajoutée · '||(p_data->>'title');
 WHEN 'task_status' THEN
  IF NOT public.is_office() AND (t.assignee_id IS DISTINCT FROM auth.uid() OR NOT public.has_role(auth.uid(),'technicien')) THEN RAISE EXCEPTION 'Intervention non assignée'; END IF;
  IF c.quote_validated_at IS NULL THEN RAISE EXCEPTION 'Devis non validé'; END IF;
  UPDATE public.tasks SET status=p_data->>'status',part=coalesce(p_data->>'part',''),delivery_date=nullif(p_data->>'delivery_date','')::date,notes=coalesce(p_data->>'notes','') WHERE id=t.id;
  label:=t.title||' · '||(p_data->>'status');
  IF p_data->>'status' IN ('En attente de pièces','Terminée') AND t.status IS DISTINCT FROM p_data->>'status' THEN INSERT INTO public.notifications(case_id,title) VALUES(c.id,label); END IF;
 WHEN 'return' THEN
  IF c.quote_validated_at IS NULL OR NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id) OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>'Terminée') THEN RAISE EXCEPTION 'Toutes les interventions doivent être terminées'; END IF;
  UPDATE public.cases SET returned_at=now() WHERE id=c.id; label:='Véhicule restitué au client';
 WHEN 'sms_retry' THEN
  IF NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id) OR EXISTS(SELECT 1 FROM public.tasks WHERE case_id=c.id AND status<>'Terminée') THEN RAISE EXCEPTION 'Véhicule non prêt'; END IF;
  INSERT INTO public.sms_logs(case_id,body,status,automatic) VALUES(c.id,'Bonjour '||split_part(c.client_name,' ',1)||', votre '||c.brand||' '||c.model||' est prêt à être récupéré à la Carrosserie de Vendeville, 21 rue de Faches, 59175 Vendeville. À bientôt !',CASE WHEN c.phone='' THEN 'Numéro manquant' ELSE 'Test enregistré' END,false);
  label:='Relance SMS manuelle · mode test';
 ELSE RAISE EXCEPTION 'Action inconnue'; END CASE;
END IF;
INSERT INTO public.events(case_id,actor_id,title) VALUES(result,auth.uid(),label);
IF p_action='task_status' AND NOT EXISTS(SELECT 1 FROM public.tasks WHERE case_id=result AND status<>'Terminée') THEN
 INSERT INTO public.sms_logs(case_id,body,status) VALUES(result,'Bonjour '||split_part(c.client_name,' ',1)||', votre '||c.brand||' '||c.model||' est prêt à être récupéré à la Carrosserie de Vendeville, 21 rue de Faches, 59175 Vendeville. À bientôt !',CASE WHEN c.phone='' THEN 'Numéro manquant' ELSE 'Test enregistré' END) ON CONFLICT(case_id) WHERE automatic DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n>0 THEN INSERT INTO public.notifications(case_id,title) VALUES(result,'Véhicule prêt à restituer · '||c.plate); END IF;
END IF;
RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.case_action(text,uuid,jsonb) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.case_action(text,uuid,jsonb) TO authenticated;
CREATE FUNCTION public.set_staff_role(p_user uuid,p_role public.app_role) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN IF NOT public.has_role(auth.uid(),'responsable') THEN RAISE EXCEPTION 'Réservé au responsable'; END IF; IF p_user=auth.uid() THEN RAISE EXCEPTION 'Vous ne pouvez pas modifier votre propre rôle'; END IF; DELETE FROM public.user_roles WHERE user_id=p_user; INSERT INTO public.user_roles(user_id,role) VALUES(p_user,p_role); END $$;
REVOKE ALL ON FUNCTION public.set_staff_role(uuid,public.app_role) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.set_staff_role(uuid,public.app_role) TO authenticated;
CREATE POLICY files_read ON storage.objects FOR SELECT TO authenticated USING(bucket_id='dossiers' AND public.can_read_case((storage.foldername(name))[1]::uuid));
CREATE POLICY files_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='dossiers' AND (select public.is_office()) AND public.can_read_case((storage.foldername(name))[1]::uuid));