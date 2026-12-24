-- À exécuter APRÈS un retour à une version de l'application antérieure au RBAC (elle ne connaît que trois rôles) :
--   docker exec -i cdvapp-sb-db psql -U postgres -h localhost -d postgres -X -v ON_ERROR_STOP=1 < rollback-rbac.sql
-- Chaque rôle est ramené au rôle historique équivalent ou inférieur, jamais supérieur. Rôles d'origine gardés dans role_changes.
BEGIN;
ALTER TABLE public.user_roles DISABLE TRIGGER protect_last_super_admin;
WITH mapped AS (
  SELECT user_id, role AS old, CASE role WHEN 'super_admin' THEN 'responsable' ELSE 'technicien' END::public.app_role AS new
  FROM public.user_roles WHERE role IN ('super_admin','chef_atelier','carrossier','peintre')
), done AS (
  UPDATE public.user_roles r SET role = m.new FROM mapped m WHERE m.user_id = r.user_id RETURNING r.user_id
)
INSERT INTO public.role_changes(user_id, old_role, new_role, action, note)
SELECT user_id, old::text, new::text, 'role', 'retour arrière RBAC' FROM mapped;
ALTER TABLE public.user_roles ENABLE TRIGGER protect_last_super_admin;
COMMIT;
