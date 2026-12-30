# Signature électronique des devis

Le client reçoit un lien personnel, consulte le devis, le télécharge, puis le signe ou le refuse depuis un ordinateur ou un téléphone, sans compte. Le service est Documenso Community, hébergé sur notre serveur (`signature.carrosserie-cdv.fr`), sans abonnement ni coût par signature.

## Règles

- Seuls le service administratif et l'administrateur envoient, relancent et annulent. L'accueil consulte.
- Le devis doit être complet (client, e-mail, lignes, montant), dans ses 30 jours, et les informations de l'entreprise remplies. Il est d'abord **finalisé** : contrôles refaits par la base, PDF définitif conservé avec son empreinte, contenu figé. Toute correction passe par une nouvelle version, à finaliser à son tour.
- Une seule demande vivante par devis. Le lien expire au plus tard le dernier jour de validité du devis.
- Envoyé ou consulté n'est pas accepté. Seule la fonction `signature_accept` accepte le devis, après contrôle.
- La signature n'enregistre jamais la réception du véhicule : elle la rend possible.
- Aucune relance automatique.
- Le client ne peut signer qu'après avoir saisi un code reçu par e-mail. Une signature sans code vérifié n'accepte pas le devis.

## Parcours

Brouillon → Finalisé → Envoyé pour signature → Signé et accepté (ou refusé, expiré, annulé) → réception par l'accueil → travaux.

L'accord écrit reçu autrement reste possible sur un devis finalisé ou envoyé, avec son justificatif.

## Qui envoie quoi

| Message | Envoyé par | Doublon évité par |
|---|---|---|
| Invitation à signer | Application | une seule demande vivante par devis ; invitation de Documenso désactivée |
| Code de vérification | Documenso | envoyé seulement quand le client termine sa signature |
| Relance | Application, sur action d'un employé | état relu avant l'envoi |
| Copie signée et confirmation | Application | `copy_sent_at` |

Les deux services utilisent la même boîte Hostinger. L'application envoie en TLS, sans pixel de suivi ni réécriture des liens.

## Code par e-mail

Fonction d'origine de Documenso (`accessAuth: TWO_FACTOR_AUTH`), sans SMS ni coût. Code à 6 chiffres, valable 5 minutes. Au plus 5 demandes et 5 essais par signataire et par quart d'heure ; ensuite, même le bon code est refusé jusqu'à la fin du délai. Après signature, le lien n'accepte plus de code. L'application lit la vérification dans le journal de Documenso, l'enregistre (`verified_at`) et l'archive avec les preuves.

Limite : le code prouve l'accès à la boîte e-mail au moment de signer. Il ne prouve pas l'identité civile. Une personne qui lit cette boîte peut signer.

## États

| État technique (`signature_requests.status`) | Affichage | Devis |
|---|---|---|
| `preparation` | Envoi en cours | inchangé |
| `envoye`, `consulte` | Envoyé pour signature, Consulté | Envoyé |
| `signe` | Signé · contrôle en cours (réception bloquée) | Envoyé |
| `accepte` | Signé et accepté | Accepté |
| `a_verifier` | Signature à vérifier (non retenue, équipe prévenue) | inchangé |
| `refuse` | Refusé par le client | Refusé |
| `expire` | Lien expiré | inchangé |
| `annulation`, `annule` | Annulation en cours, Demande annulée | inchangé |
| `erreur` | Erreur d'envoi | inchangé |

## Ce que vérifie `signature_accept`

Dans une seule transaction : document et demande d'origine, signataire et son adresse, empreinte du PDF original, version, numéro et montant du devis, statut « Envoyé », dossier ouvert, date de signature dans la validité, présence dans l'archive du PDF signé, du certificat et du journal. Au moindre écart, le devis n'est pas accepté. Une pièce manquante laisse la demande en `signe` : elle est reprise au contrôle suivant.

## Webhook et contrôle périodique

`POST /api/webhooks/documenso` compare le secret `X-Documenso-Secret` et dédoublonne. Son contenu n'est jamais cru : il déclenche une relecture de l'état chez Documenso. Documenso ne signe pas ces requêtes et abandonne après quatre essais ; `POST /api/signatures/sync`, appelé toutes les cinq minutes par `carrosserie-cdv-app-signatures.timer`, rattrape le reste.

## Nouvelle version

« Préparer une nouvelle version », annuler, refuser ou accepter autrement révoque la demande en cours. Si le client avait signé juste avant, sa signature est archivée mais n'autorise rien. Un devis signé ne se modifie pas : après réception, on passe par un devis complémentaire.

## Pièces conservées

Bucket privé `archives`, dossier `signatures/<demande>/` : `devis-original.pdf`, `devis-signe.pdf`, `certificat.pdf`, `journal.pdf`, avec leurs empreintes SHA-256 en base. Copie du PDF signé dans le dossier, comme justificatif. Ces pièces restent lisibles si Documenso est arrêté.

## Portée juridique

C'est une signature électronique **simple** (eIDAS). Le cachet du PDF utilise un certificat auto-signé : il prouve que le fichier n'a pas été modifié, pas l'identité du client. Ce n'est ni une signature avancée ni une signature qualifiée. L'identité repose sur le code reçu par e-mail, l'adresse IP, l'appareil et l'horodatage du serveur (non qualifié).

- Règlement eIDAS, article 25 : une signature simple ne peut pas être écartée au seul motif qu'elle est électronique ou non qualifiée. Seule la signature qualifiée équivaut de plein droit à une signature manuscrite.
- Code civil, article 1366 : l'écrit électronique vaut l'écrit papier si son auteur peut être identifié et si son intégrité est garantie.
- Code civil, article 1367 : le procédé doit être un moyen fiable d'identification lié à l'acte. Cette fiabilité n'est présumée que pour la signature qualifiée ; ici, l'atelier doit pouvoir l'établir en cas de contestation, d'où l'archivage des preuves.

Le texte affiché au signataire est une proposition, à faire valider par un juriste. Il est défini dans `deploy/documenso/`.

## Conservation

Durées réglables dans Paramètres, provisoires : 5 ans pour les devis, preuves et journaux ; 10 ans pour les factures. **Rien n'est supprimé automatiquement.** Un dossier en litige peut être marqué : il sort alors de toute purge future. La rétention des sauvegardes techniques (7 jours, 4 semaines, 12 mois) est distincte.

Données traitées pour la signature : nom, e-mail, adresse IP, appareil, horodatages, signature. Finalité : exécution et preuve du contrat. Accès : service administratif et administrateurs. À inscrire au registre des traitements ; la durée est à valider par le responsable de traitement.

## Activation

1. Appliquer les migrations 0035 et 0036 et réexécuter `db/bootstrap.sql`.
2. Ajouter les variables de `deploy/vps/documenso.env.example` à `shared/app.env`.
3. Créer le webhook dans Documenso (`/opt/documenso/RUNBOOK.md`).
4. Installer le minuteur `carrosserie-cdv-app-signatures.timer`.
5. Renseigner la boîte Hostinger (application et Documenso).
6. Essai : `DOCUMENSO_ENABLED=true`, `DOCUMENSO_TEST_RECIPIENTS=<adresse de test>`, puis redémarrer.
7. Envois commerciaux, après validation de l'essai : `DOCUMENSO_LIVE=true` et redémarrage.

Avant d'appliquer les migrations, enregistrer les fonctions actuelles : `db/snapshot-functions.sh <fichier.sql>`. Pour revenir à la version précédente de l'application, rejouer ce fichier puis lancer `scripts/rollback.sh previous` : aucune donnée n'est perdue.

Retour arrière : `DOCUMENSO_ENABLED=false` et redémarrage. Les demandes déjà envoyées restent signables dans Documenso, mais ne sont plus relues tant que l'option est coupée.
