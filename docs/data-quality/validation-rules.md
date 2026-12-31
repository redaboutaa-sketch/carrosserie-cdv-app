# Règles de validation

Les mêmes exemples (`src/test/quality-cases.ts`) sont vérifiés sur l’écran et dans la base.

- **Téléphone** : pays au choix, France par défaut, enregistré au format international. Un numéro fixe est accepté. L’écran utilise `libphonenumber-js` (gratuit, sans appel réseau) ; la base vérifie la structure du numéro.
- **E-mail** : syntaxe, espaces retirés, adresses fictives refusées. Une faute probable (`gmial.com`) est proposée, jamais corrigée d’office. États : renseigné, vérifié (code de signature saisi par le client), rejeté (signalé par l’équipe). Une adresse rejetée ne reçoit plus d’envoi tant qu’elle n’est pas corrigée. Un e-mail de devis différent de la fiche est signalé avant la finalisation.
- **Noms** : accents, apostrophes et tirets acceptés. « N/A », « inconnu », « test », « --- » sont refusés.
- **Immatriculation** : `ab123cd` devient `AB-123-CD`, `123abc59` devient `123 ABC 59`. Étrangère, ancienne, collection, provisoire ou véhicule non immatriculé : choix explicite et précision obligatoire.
- **VIN** : 17 caractères sans I, O ni Q. Pas de contrôle de clé, car elle n’est pas universelle. Facultatif depuis la migration 0039 : un champ vide ne bloque rien. Un VIN saisi qui n’a pas 17 caractères demande un motif. Un VIN déjà présent sur une autre fiche est refusé.
- **SIRET** : 14 chiffres et clé de contrôle, avec la règle propre à La Poste. Exigé seulement pour un professionnel établi en France.
- **Doublons de clients** : même téléphone, e-mail ou SIRET : il faut utiliser la fiche existante ou écrire pourquoi en créer une autre. Même nom ou même raison sociale : simple alerte. Aucune fusion automatique ; la fusion est réservée à l’administrateur et la fiche écartée est conservée.
- **Changement de propriétaire** : confirmation explicite ; l’ancien client garde son historique.
- **Kilométrage** : une baisse demande un motif.
- **Modifications simultanées** : la seconde personne est prévenue au lieu d’écraser la première.
- **Ancienne fiche** : un manque ancien n’empêche pas de corriger autre chose ; effacer une valeur obligatoire est refusé.
