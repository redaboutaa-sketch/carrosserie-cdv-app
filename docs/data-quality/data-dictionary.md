# Dictionnaire des données

Ajouts des migrations `0037_qualite_donnees` et `0038_controles_par_etape`. Les champs existants sont réutilisés ; aucun n’est supprimé ni renommé. Une valeur inconnue reste vide : elle n’est jamais remplacée par une valeur fictive.

| Table | Champ | Type | Rôle |
|---|---|---|---|
| customers | first_name, last_name | texte | Identité (contact pour un professionnel). `name` reste le nom affiché |
| customers | address_extra, country | texte, code ISO à 2 lettres | Complément d’adresse et pays. Pays vide sur les anciennes fiches |
| customers | phone_e164 | calculé | Téléphone au format international, vide si non reconnu |
| customers | vat_number | texte | N° de TVA intracommunautaire |
| customers | billing_address | jsonb | Adresse de facturation distincte (facultative) |
| customers | email_rejected_at | date | Message non distribué signalé par l’équipe |
| customers | merged_into | référence | Fiche conservée après une fusion |
| vehicles | energy, color, paint_code | texte | Énergie, couleur, code peinture |
| vehicles | plate_kind, plate_note | texte | Cas particulier d’immatriculation et sa justification |
| vehicles | vin_note | texte | Motif d’un VIN absent ou antérieur au format à 17 caractères |
| cases | customer_id | référence | Client du dossier, figé lors de la création |
| cases | care_mode, care_note | texte | Qui prend en charge les réparations |
| cases | damage | texte | Description des dommages |
| cases | quality_grace | booléen | Véhicule déjà à l’atelier lors de la mise en place : averti, jamais arrêté |
| case_claims | data | jsonb | Assurance : compagnie, sinistre, date, contrat, expert, rapport, accord, franchise, part couverte |
| data_rules | (table) | | Référentiel unique des règles |
| data_exceptions | (table) | | Exceptions : règle, motif, justificatif, auteur, date, retrait |
| quality_history | (table) | | Un relevé de l’indice par jour d’ouverture du tableau |
| registry_events | changes | jsonb | Champs modifiés |

## Accès et RGPD

- Aucune table n’est accessible sans connexion. Les écritures passent uniquement par des fonctions qui vérifient le rôle.
- `case_claims` n’est lisible que par l’accueil, l’administratif et l’administrateur : les techniciens ne voient ni contrat ni montant.
- Le journal d’une fiche client retient le nom des champs modifiés, pas leurs valeurs. Celui d’un véhicule retient l’avant et l’après.
- Ne sont pas demandés : date de naissance, pièce d’identité, consentement marketing.
- Deux annuaires publics gratuits sont interrogés : l’adresse saisie est envoyée à la Base Adresse Nationale ; le SIRET, à l’annuaire des entreprises, sur clic. Ni nom, ni téléphone, ni e-mail ne sont transmis.
