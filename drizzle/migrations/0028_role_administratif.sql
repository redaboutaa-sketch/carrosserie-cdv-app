-- Rôle Administratif : devis, factures et règlements, sans la gestion des comptes ni la rentabilité.
-- Migration séparée : PostgreSQL interdit d'utiliser une valeur d'énumération dans la transaction qui l'ajoute.
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'administratif';
