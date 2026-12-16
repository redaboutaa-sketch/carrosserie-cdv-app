# Travail en cours
## Correctifs demandés le 13 décembre 2026
- [ ] Devis : parcours Brouillon → Envoyé → Accepté/Refusé → Facturé, envoi Brevo réel avec PDF, accord externe tracé, synchronisation atelier et facture idempotente.
- [ ] E-mail « véhicule prêt » : états explicites, reprise après échec ou coupure, relance sans changer les interventions, prévisualisation sur dossier restitué.
- [ ] SMS : libellés « SMS simulé » partout tant qu’aucun prestataire réel n’est connecté.
- [ ] Entreprise : paramètres responsable, champs légaux confirmés uniquement, blocage avant envoi/facture et instantané émetteur des nouvelles factures.
- [ ] Accès et atelier : états d’authentification distincts, recherche/filtres/pagination côté serveur, droits vérifiés pour chaque action.
- [ ] Vérifications : données et destinataires fictifs, rôles responsable/accueil/technicien, aucune publication ni message à un vrai client.
- [ ] Accès mécaniciens et carrossiers : comptes individuels sur adresses fournies, écran « Mes interventions » simplifié et tactile, limité aux interventions assignées.

- [x] Tableau de bord, recherche, filtres et dossiers de démonstration.
- [x] Saisie des véhicules, devis, interventions et restitution.
- [x] Accès et conservation préparés dans Lovable Cloud ; contrôle signé en attente ci-dessous.
- [x] Notifications, journal SMS test et protection contre les doublons.
- [x] Scénario de démonstration à deux interventions et affichage mobile vérifiés ; neuf tests réussis.
- [ ] SMS réels : en attente du prestataire et de sa connexion (mode test conservé).
- [x] Premier responsable atelier : compte existant contact.carrosserie.cdv@gmail.com, adresse confirmée et rôle responsable attribué ; présence du rôle vérifiée dans Lovable Cloud.
- [x] Connexion et accès aux rubriques avec le compte responsable : confirmés par le propriétaire dans l’application.
- [ ] Parcours Cloud réel complet : créations, modifications et permissions des autres rôles restent à vérifier avec des comptes autorisés.

## Évolution vers la gestion automobile complète
- [x] Phase 1 — audit initial : inventaire, politiques Cloud, neuf tests et ouverture de connexion vérifiés ; conclusions dans .lovable/reviews/evolution-audit.md.
- [ ] Phase 1 — sécurité de bout en bout : accès responsable confirmé par le propriétaire ; restrictions accueil/technicien et opérations réelles restent à vérifier, aucune certification revendiquée.
- [x] Phase 2 — clients et véhicules : fiches, coordonnées, types, VIN, recherche, rattachement et historique.
- [x] Créations, modifications, VIN, recherche, historique et affichage mobile vérifiés en démonstration ; 17 tests réussis.
- [ ] Répertoire Cloud connecté : accès responsable confirmé par le propriétaire ; créations et modifications réelles restent à vérifier.
- [x] Phase 2 — devis : page Devis, acceptation (notification de démarrage des travaux), envoi au client en mode test avec PDF et mentions légales, transformation en facture ; 21 tests.
- [ ] Mentions légales : SIRET, TVA intracommunautaire, forme juridique et assurance à fournir par le propriétaire.
- [ ] Envoi réel des devis par e-mail : à connecter à Brevo.
- [x] E-mail client « véhicule terminé » : Brevo connecté avec le compte reda.boutaa@gmail.com, expéditeur contact@carrosserie-cdv.fr actif, e-mail test responsable accepté, déclenchement de démonstration et 23 tests vérifiés.
- [ ] Premier envoi client réel : dossier Clio « vidange » déjà restitué ; bouton « Envoyer une seule fois » préparé sans modifier la restitution ni l’intervention. Session responsable non autorisée pour le test : aucun e-mail envoyé ; l’utilisateur doit cliquer, puis l’acceptation Brevo et l’absence de doublon restent à vérifier.
- [ ] Phase 2 — planning : après les fiches clients/véhicules et présentation du périmètre.
- [ ] Phase 3 : fournisseurs, pièces, facturation et rentabilité ; après phase 2 et présentation.
- [ ] Phase 4 : site commercial et espace client ; après phase 3 et présentation.
- [ ] Phase 5 : notifications et assistant IA ; après phase 4 et présentation.
- [ ] Phase 6 : tests fonctionnels, sécurité et préparation de la production ; après phase 5.
