# Audit initial — évolution de la Carrosserie de Vendeville

## Vérifications effectuées
- Les neuf tests existants réussissent : huit règles de démonstration et un test de routage.
- La page Interventions et l’ouverture de la connexion ont été exercées dans le navigateur, sans création de compte ni envoi.
- Les sept tables métier existantes ont leur protection par ligne activée. Les politiques de lecture ciblent les comptes authentifiés ; les documents du bucket dossiers sont limités au dossier accessible.
- Les opérations métier passent par des fonctions avec contrôle du rôle et un historique. Les fonctions inspectées ont un chemin de recherche fixé ; elles ne donnent pas d’exécution aux visiteurs anonymes.
- La requête réelle indique zéro compte, profil, rôle, dossier et intervention. Les données actuellement visibles sont fictives.
- Adresse responsable confirmée : contact.carrosserie.cdv@gmail.com. Aucun compte créé et aucun rôle attribué pendant cet audit.

## Existant à conserver
Tableau de bord des véhicules, recherche et filtres, dossiers par entrée, validation du devis par référence et mode de confirmation, interventions après validation, affectation, pièces manquantes, restitution, notifications et journal SMS de test. La documentation privée dispose déjà d’un parcours de dépôt et de liens temporaires ; ce parcours n’a pas été exercé avec un compte réel.

## Écart avec le document
Le tableau de bord actuel suit des volumes et des statuts, pas le chiffre d’affaires. Le devis actuel est une validation, pas un éditeur de lignes ni une acceptation client avec preuve numérique. Les fiches clients/véhicules restent des informations de dossier ; pas encore de référentiel client, VIN ou historique véhicule structuré. Le Kanban existe avec quatre statuts de tâches, sans planning ni ressources.

Les modules financiers, fournisseurs et stocks, sinistres structurés, réception numérique, temps salariés, site commercial, espace client et assistant IA ne sont pas encore présents dans le périmètre applicatif inspecté. Trois rôles atelier existent ; les sept rôles cibles nécessiteront une extension sans casser les permissions actuelles.

## Risques et améliorations envisagées
1. Vérifier les permissions de bout en bout avec des comptes autorisés : responsable, accueil et technicien assigné/non assigné. Les lectures de politiques ne remplacent pas ces tests.
2. Distinguer chargement du rôle, absence de rôle et échec réseau, et éviter une réponse ancienne lors d’un changement de compte.
3. Remplacer les chargements plafonnés de collections par une pagination cohérente avant de traiter un volume important de dossiers. Les plafonds actuels peuvent donner une vue incomplète.
4. Tester les transitions limites et leur cohérence entre démonstration et opérations Cloud ; ne pas présenter les tests en mémoire comme une preuve de sécurité réelle.
5. Préparer la matrice des nouveaux rôles, la conservation et une procédure de sauvegarde/restauration avant ouverture à des clients.

## Limites
Aucun test utilisateur authentifié, de dépôt de document réel, de restauration ou de livraison externe effectué. Aucun prestataire SMS ou paiement configuré par cet audit. Aucun diagnostic de conformité réglementaire ni certification. Aucun changement métier, de schéma, de compte ou de données pendant cette étape.

## Suite par phases
Phase 2 : choix du premier module demandé au propriétaire, puis présentation du périmètre précis avant modification.
Phase 3 : pièces/fournisseurs, facturation et rentabilité, après les données commerciales de phase 2.
Phase 4 : site public et espace client, après les droits et dossiers adaptés.
Phase 5 : notifications et IA sur données autorisées ; aucun envoi réel de test sans autorisation.
Phase 6 : vérification fonctionnelle et sécurité, puis préparation de mise en production.
