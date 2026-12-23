# Travail en cours
## Cahier « Automatisation des devis et factures » (23 décembre 2026)
- [x] Lot 1 — génération assistée des devis : bouton « Générer un devis » depuis le dossier, assistants Mécanique / Carrosserie / Pare-brise, reprise des pièces du dossier, remise, assurance (franchise, prise en charge, reste à charge) sur devis, facture et PDF, tarifs unitaires et activité dans la grille. Vérifié en démonstration (devis mécanique 144 € TTC, reste client 44 €, PDF relu) ; 96 tests.
- [x] Lot 1 bis — décision du 23 décembre 2026 : création, modification, envoi, accord et facturation des devis réservés à l’administrateur (responsable) en base et dans l’écran ; l’accueil consulte seulement.
- [ ] Lot 1 — restes : non essayé avec le compte responsable réel ni avec un compte accueil réel ; tarifs mécanique / pare-brise / ADAS / impact à saisir par l’administrateur dans la grille (aucun prix inventé) ; la validation du devis saisie dans le dossier atelier (référence + mode) reste ouverte à l’accueil ; prix et règlements étaient déjà réservés au responsable.
- [x] Lot 2 — factures brouillon modifiables (sans numéro), conversion d’un devis accepté en brouillon (un seul par devis, devis conservé), facture directe depuis le dossier sans devis (« Générer une facture », « Nouvelle facture »), émission avec case de vérification, historique dans le dossier, archivage du PDF à l’émission. Vérifié en démonstration (facture directe 300 € TTC F-2026-0001, conversion d’un devis F-2026-0002) ; 101 tests.
- [ ] Lot 2 — restes : non essayé sur les données réelles (une facture émise est définitive et l’émission reste bloquée par les mentions légales manquantes) ; la conversion exige un devis accepté ; l’ancienne émission directe depuis un devis reste disponible en base pour l’application déjà publiée.
- [ ] Lot 3 — avoirs (total / partiel, motif, solde, PDF, plafond au reste à créditer).
- [ ] Lot 4 — import d’un rapport d’expertise par IA (PDF ou image), tableau modifiable, comparaison expert / tarifs internes, rapport complémentaire.
- [ ] Lot 5 — documents commerciaux, prix et règlements réservés à l’administrateur (en attente de la réponse sur l’accueil), changement d’administrateur sécurisé, trois modèles PDF, aperçu / impression, rentabilité avec remises et avoirs, dossier véhicule unique (assurance, sinistre, expertises, règlements).

## Cahier complet « OPTIMISATION DE L’ERP » (second envoi du 19 décembre 2026)
- [x] Phase 1 — planning : onglet « Planning » (jour / semaine / mois, par salarié ou par poste, glisser-déposer, rendez-vous depuis le dossier, liste « À planifier », conflits, créneaux libres, urgences, restitution prévue, taux d’occupation, congés et absences, couleurs par activité) ; horaires et postes dans Paramètres. Vérifié en démonstration, puis en réel avec un compte et un dossier fictifs supprimés ensuite ; 56 tests.
- [x] Phase 1 — chronomètre salarié : Commencer / Pause / Reprendre / Terminer tenu côté serveur, un seul chronomètre par salarié, notification « Temps prévu dépassé ». Vérifié avec un compte d’essai fictif.
- [ ] Phase 1 — restes : postes de travail réels à saisir par le responsable (liste vide) ; notification automatique de retard (aujourd’hui affiché dans les alertes du planning seulement) ; glisser-déposer au doigt sur tablette (toucher l’intervention ouvre le formulaire) ; comparaison avec le temps facturé (phase 3) ; durée prévue par défaut 1 h ; salariés affichés « Collaborateur » tant que leur nom n’est pas renseigné.
- [x] Phase 2 — onglet « Pièces et fournisseurs » : demandes salarié avec références, urgence, blocage et photo privée ; validation/refus ; réservation et consommation sur le dossier ; commandes et bon PDF ; réceptions contrôlées avec documents privés ; stock physique/réservé/disponible/commandé, alertes et ajustements ; retours/avoirs ; prix et marges ; comparaison fournisseurs. Vérifié en démonstration puis en réel avec comptes et dossiers fictifs supprimés ensuite, y compris demande technicien sans prix d’achat, cycle complet et retour avec avoir ; 70 tests.
- [ ] Phase 2 — restes : fournisseurs, pièces, seuils et stock initial réels à saisir ; aucune commande n’est transmise automatiquement au fournisseur (PDF à télécharger) ; ajout de documents réels et comparaison de prix réels non testés ; profils mécanicien/carrossier réels non utilisés pour les essais.
- [x] Phase 3 — onglets « Rentabilité » et « Objectifs », réservés au responsable : coût horaire employeur daté et historisé par salarié, marge directe par véhicule (facturé HT − main-d’œuvre réelle − pièces consommées), prévisionnel distinct du réalisé, données manquantes signalées, rentabilité par salarié, charges fixes mensuelles, règlements des factures (encaissé / reste dû), tableau de bord avec graphiques, exports PDF et Excel ; objectifs mensuels et annuels (CA, marge, heures facturées, occupation, véhicules traités) avec progression. Vérifié en démonstration, puis en réel avec un compte et un dossier fictifs supprimés ensuite (devis accepté, coût horaire, charge fixe, objectifs ; accès refusés à l’accueil et au technicien) ; 81 tests.
- [ ] Phase 3 — restes : coûts horaires, charges fixes et objectifs réels à saisir par le responsable ; calcul sur facture réelle et saisie d’un règlement non essayés en réel (aucune facture émise, et une facture d’essai serait définitive) ; pas de rôle « direction » distinct du responsable ; le coût d’une intervention est daté par son créneau planifié (sinon par l’entrée du véhicule) ; la main-d’œuvre facturée est répartie entre salariés au prorata du temps chronométré ; charges fixes comptées par mois entier.
- [x] Phase 4 — synchronisation : rentabilité actualisée après facture, consommation de pièce et fin d’intervention ; TVA par ligne (totaux par taux, PDF, serveur) ; originaux PDF archivés (devis envoyés, factures émises) dans un espace privé réservé au bureau ; notifications et SMS paginés ; accès durcis (catalogue et stock fermés aux comptes sans rôle, demandes de pièces, vérification des rôles, mentions légales manquantes) ; contrôle approfondi : 0 critique, 5 avertissements corrigés. Vérifié en démonstration, puis en réel par profil (sans rôle, technicien, accueil, responsable) avec un compte et un dossier fictifs supprimés ensuite ; 85 tests. Rapport final remis dans les fichiers (Rapport-final-ERP-Carrosserie-de-Vendeville.pdf).
- [x] Phase 4 — contrôle qualité obligatoire : validation réservée au responsable, restitution bloquée sinon, contrôle annulé si une intervention est rouverte ou ajoutée ; vérifié en démonstration et en réel.
- [ ] Phase 4 — restes : archivage réel d’une facture et d’un devis envoyé non essayé (aucune facture, envoi bloqué par les mentions légales) ; changement de page des notifications au-delà de 20 lignes vérifié par test automatique seulement ; 6 avertissements de sécurité laissés ouverts (liens privés valables 1 minute, adresse du destinataire saisie par le bureau) ; non réalisés : graphiques journaliers / hebdomadaires / annuels, « écart avec la période précédente » et objectif de rentabilité par salarié, rôle direction distinct ; la restauration d’une sauvegarde se fait dans More → Database → Manage → Backups (non déclenchée).

## Optimisation de l’ERP (cahier du 19 décembre 2026)
- [x] Étape 1 — corrections : coordonnées du client reprises de sa fiche au choix du véhicule ; PDF sur plusieurs pages sans chevauchement, pagination et totaux cohérents ; arrondi au centime par ligne ; devis et factures paginés côté serveur (plus de plafond à 500) ; résumé IA réservé à l’accueil/responsable et relu côté serveur ; factures émises non modifiables ni supprimables en base.
- [x] Étape 2 — onglet « Tarifs et prestations » : grille en base (T1 95, T2 105, T3 105, peinture 85, ingrédients 75 €/h), horaire ou forfait, TVA, activation, date d’effet, tarifs par clientèle, historique avec auteur, modification réservée au responsable, proposition automatique dans les devis. Vérifié en démonstration et par 45 tests ; non vérifié avec le compte responsable réel.
- [ ] Limite connue : un devis porte un seul taux de TVA (celui de la première prestation choisie, modifiable) ; TVA par ligne à décider.
- [ ] Étape 3 — tableau de bord cliquable (retards, devis en attente, CA, impayés, règlements assurances, marge, heures) : dépend du suivi des règlements, des heures et des coûts ; à présenter avant de commencer.
- [ ] Étape 4 — interventions : pause/reprise, pièce manquante, demande de matériel, commentaire, photos avant/après, chronomètre, notification du responsable.
- [ ] Étape 5 — planning jour/semaine/mois.
- [x] Étape 6 — pièces et fournisseurs : voir la phase 2 du cahier complet ci-dessus.
- [ ] Étape 7 — onglet « Sinistres et assurances ».
- [x] Étape 8 — rentabilité par dossier (réservée à la direction) : voir la phase 3 du cahier complet ci-dessus.
- [ ] Étape 9 — contrôle qualité validé par le responsable, signature à la restitution, suivi du règlement.
- [ ] Étape 10 — revue des permissions par profil, procédure de sauvegarde/restauration, essais tablette et smartphone ; rapport final.

## Correctifs demandés le 13 décembre 2026
- [x] Devis : parcours Brouillon → Envoyé → Accepté/Refusé → Facturé, envoi Brevo réel avec PDF, accord externe tracé, synchronisation atelier et facture idempotente.
- [x] E-mail « véhicule prêt » : états explicites, reprise après échec ou coupure, relance sans changer les interventions, prévisualisation sur dossier restitué.
- [x] SMS : libellés « SMS simulé » partout tant qu’aucun prestataire réel n’est connecté.
- [x] Entreprise : paramètres responsable, blocage avant envoi/facture et instantané émetteur des nouvelles factures.
- [ ] Informations légales (forme, capital, SIRET, TVA, assurance) : à saisir par le responsable dans Paramètres ; tant qu’elles manquent, l’envoi réel des devis et les factures restent bloqués.
- [x] Accès et atelier : états d’authentification distincts, recherche/filtres/pagination côté serveur, droits vérifiés pour chaque action.
- [x] Vérifications : 33 tests, parcours devis en démonstration, rôle technicien vérifié avec compte fictif ; aucune publication ni message à un vrai client.
- [ ] Rôles responsable et accueil sur données réelles, et envoi réel d’un devis : non vérifiés (session responsable non autorisée, informations légales manquantes).
- [x] Écran simplifié mécaniciens et carrossiers : « Mes interventions » tactile (Commencer / Terminer), menu réduit, limité aux interventions assignées ; vérifié avec un compte et un dossier fictifs, supprimés ensuite.
- [x] Compte mécanicien atelier.meca.cdv@gmail.com : compte existant, e-mail confirmé et rôle « Mécanicien / carrossier » attribué puis vérifié le 16 décembre 2026 ; aucune intervention assignée à cette date, connexion non testée.
- [ ] Compte carrossier atelier.carrosserie.cdv@gmail.com : absent au contrôle du 16 décembre 2026 ; création avec mot de passe privé depuis « Se connecter → Créer un compte », puis confirmation du lien reçu par e-mail attendues avant attribution du rôle atelier. Type individuel/partagé à confirmer.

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
- [x] Envoi réel des devis par e-mail : branché sur Brevo avec PDF joint ; premier envoi réel en attente des informations légales.
- [x] E-mail client « véhicule terminé » : Brevo connecté avec le compte reda.boutaa@gmail.com, expéditeur contact@carrosserie-cdv.fr actif, e-mail test responsable accepté, déclenchement de démonstration et 23 tests vérifiés.
- [ ] Premier envoi client réel : dossier Clio « vidange » déjà restitué ; bouton « Envoyer une seule fois » préparé sans modifier la restitution ni l’intervention. Session responsable non autorisée pour le test : aucun e-mail envoyé ; l’utilisateur doit cliquer, puis l’acceptation Brevo et l’absence de doublon restent à vérifier.
- [ ] Phase 2 — planning : après les fiches clients/véhicules et présentation du périmètre.
- [ ] Phase 3 : fournisseurs, pièces, facturation et rentabilité ; après phase 2 et présentation.
- [ ] Phase 4 : site commercial et espace client ; après phase 3 et présentation.
- [ ] Phase 5 : notifications et assistant IA ; après phase 4 et présentation.
- [ ] Phase 6 : tests fonctionnels, sécurité et préparation de la production ; après phase 5.
