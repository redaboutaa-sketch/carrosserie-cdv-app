# Signature électronique des devis

Le client reçoit un lien personnel, consulte le devis, le télécharge, puis le signe ou le refuse depuis un ordinateur ou un téléphone, sans compte. Le service est Documenso Community, hébergé sur notre serveur (`signature.carrosserie-cdv.fr`), sans abonnement ni coût par signature.

## Règles

- Seuls le service administratif et l'administrateur envoient, relancent et annulent. L'accueil consulte.
- Le devis doit être complet (client, e-mail, lignes, montant), dans ses 30 jours, et les informations de l'entreprise remplies. La fenêtre de confirmation vaut finalisation : le contenu est figé dès l'envoi.
- Une seule demande vivante par devis. Le lien expire au plus tard le dernier jour de validité du devis.
- Envoyé ou consulté n'est pas accepté. Seule la fonction `signature_accept` accepte le devis, après contrôle.
- La signature n'enregistre jamais la réception du véhicule : elle la rend possible.
- Aucune relance automatique.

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

C'est une signature électronique **simple** (eIDAS). Le cachet du PDF utilise un certificat auto-signé : il prouve que le fichier n'a pas été modifié, pas l'identité du client. Ce n'est ni une signature avancée ni une signature qualifiée. L'identité repose sur l'accès à la boîte e-mail, l'adresse IP, l'appareil et l'horodatage du serveur. La durée de conservation est à valider par le responsable de traitement.

## Activation

1. Appliquer la migration 0035 et réexécuter `db/bootstrap.sql`.
2. Ajouter les variables de `deploy/vps/documenso.env.example` à `shared/app.env`.
3. Créer le webhook dans Documenso (`/opt/documenso/RUNBOOK.md`).
4. Installer le minuteur `carrosserie-cdv-app-signatures.timer`.
5. Passer `DOCUMENSO_ENABLED=true` et redémarrer l'application.

Retour arrière : `DOCUMENSO_ENABLED=false` et redémarrage. Les demandes déjà envoyées restent signables dans Documenso, mais ne sont plus relues tant que l'option est coupée.
