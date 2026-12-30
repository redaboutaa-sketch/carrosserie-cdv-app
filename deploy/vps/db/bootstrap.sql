-- Objets créés par Lovable Cloud hors migrations Drizzle : buckets Storage (tous privés).
-- Rejouable. Les politiques d'accès (storage.objects) viennent des migrations 0000-0018.
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('dossiers','dossiers',false,52428800), ('achats','achats',false,52428800), ('archives','archives',false,52428800)
ON CONFLICT (id) DO UPDATE SET public = false;

-- Compatibilité avec les privilèges par défaut de Lovable Cloud / Supabase hébergé :
-- la migration 0004 crée quotes/invoices sans GRANT explicite (elle s'appuie sur les ALTER DEFAULT PRIVILEGES
-- de l'hébergé), alors que la distribution self-hosted officielle (volumes/db/privileges.sql) les révoque.
-- Accès lecture seule ; la RLS (quotes_office_read / invoices_office_read) reste la règle d'accès.
-- NB : lors d'une restauration pg_dump de la source, les ACL réelles de la source sont reprises telles quelles.
GRANT SELECT ON public.quotes, public.invoices TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Moindre privilège : TRUNCATE ignore la RLS ; ni l'anonyme ni les comptes connectés n'en ont l'usage.
revoke truncate, trigger, references on all tables in schema public from anon, authenticated;
-- Journal des comptes : en ajout seul, y compris pour service_role (migration 0024).
do $$ begin if to_regclass('public.role_changes') is not null then revoke update, delete, truncate on public.role_changes from service_role; end if; end $$;
-- États des lieux : écriture par les fonctions contrôlées uniquement, y compris pour service_role (migration 0025),
-- comme le suivi d'atelier : équipes, temps, commentaires, historique des affectations (migration 0026), contrôles qualité et spécialités (0027), accords avant devis et confirmations de facturation (0029).
do $$ declare t text; begin
  foreach t in array array['inspections','inspection_photos','inspection_signatures','inspection_events','inspection_emails','inspection_checklist',
    'task_categories','case_members','task_members','task_dependencies','task_comments','task_time_log','assignment_log','notification_reads',
    'quality_checks','staff_skills','case_authorizations','billing_confirmations','signature_requests','signature_events','retention_policies','legal_holds','data_rules','data_exceptions','case_claims','quality_history'] loop
    if to_regclass('public.' || t) is not null then execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from service_role', t); end if;
  end loop;
end $$;
