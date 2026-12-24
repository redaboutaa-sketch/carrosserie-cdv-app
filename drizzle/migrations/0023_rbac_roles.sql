-- Rôles métier supplémentaires. Migration séparée : PostgreSQL interdit d'utiliser une valeur d'énumération
-- dans la transaction qui l'ajoute. Rôles existants conservés : accueil = Réceptionniste, responsable = Administrateur,
-- technicien = Mécanicien.
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'super_admin';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'chef_atelier';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'carrossier';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'peintre';
