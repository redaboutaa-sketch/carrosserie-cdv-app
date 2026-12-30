# Régularisation des données et mise en production

## Régularisation progressive

1. **Dossiers dont le devis est accepté, avant réception** : compléter client, carte grise et prise en charge avant le rendez-vous.
2. **Dossiers sans fiche véhicule ou sans client confirmé** : les relier à la main depuis le dossier.
3. **Véhicules à l’atelier** : relever VIN, couleur, énergie et code peinture sur place, sans arrêter les travaux.
4. **Fiches clients** : prénom, nom, pays et adresse au prochain contact.
5. **Doublons** : fusion au cas par cas par l’administrateur.

Aucune correction en masse n’est prévue. Toute correction massive demande une validation préalable.

## Mise en production (après validation de la matrice)

1. Sauvegarde, puis instantané des fonctions : `db/snapshot-functions.sh <fichier.sql>`.
2. Fusion de la PR et déploiement habituel, qui applique 0037 et 0038 puis rejoue `bootstrap.sql`.
3. Contrôles : accès anonyme nul, nombre de fiches inchangé, création d’un client fictif refusée si elle est incomplète.

## Retour arrière

Rejouer l’instantané des fonctions, retirer le contrôle d’envoi (`DROP TRIGGER guard_signature_recipient ON signature_requests`), puis `scripts/rollback.sh previous`. Les colonnes ajoutées restent, sans effet sur l’ancienne version. Aucune donnée n’est perdue.

## Services payants possibles, non activés

L’identification par plaque (marque, VIN, énergie) passe par des fournisseurs habilités et payants. Rien n’est souscrit ni interrogé : prix et conditions sont à demander par devis si le besoin se confirme.
