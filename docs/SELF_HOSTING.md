# Carrosserie CDV App — hébergement autonome (Supabase self-hosted, DeepSeek, Brevo)

Objectif : faire fonctionner `https://app.carrosserie-cdv.fr` sans dépendance d'exécution à Lovable Cloud
ni à Lovable AI Gateway. Les fichiers d'exploitation sont versionnés dans `deploy/vps/` et installés sur le VPS
sous `/opt/carrosserie-cdv-app/{db,scripts,supabase,proxy}` et `/etc/systemd/system/`.

## 1. Architecture cible

```
Navigateur ─► Traefik (partagé, 80/443) ─┬─► app.carrosserie-cdv.fr ─► 172.23.0.1:3101  carrosserie-cdv-app.service (Node, SSR)
                                          └─► supabase.carrosserie-cdv.fr (uniquement /auth/v1, /rest/v1, /storage/v1)
                                                 └─► Kong (cdvapp-sb-gateway, 127.0.0.1:3110 pour l'admin)
                                                       ├─ GoTrue (auth) ─┐
                                                       ├─ PostgREST ─────┼─► PostgreSQL 17 (cdvapp-sb-db, jamais exposé)
                                                       ├─ Storage (fichiers locaux) ┘
                                                       └─ Studio (basic auth, accès par tunnel SSH uniquement)
Serveur Node ─► api.brevo.com (e-mails)   ─► api.deepseek.com (revue IA, désactivée par défaut)
```

- Projet Compose `cdv-app-supabase`, conteneurs `cdvapp-sb-*`, réseau privé `10.248.141.0/27`, volumes dans
  `/opt/carrosserie-cdv-app/supabase/volumes` (aucun partage avec d'autres applications).
- Distribution **officielle** Supabase (`supabase/supabase@0ceff90`, `docker/`) non modifiée + surcharge
  `docker-compose.cdv.yml`. Passerelle **Kong** (override officiel) : Envoy exige des instances inotify, épuisées sur ce VPS.
- CORS : limité à `https://app.carrosserie-cdv.fr` dans Kong (`volumes/api/kong.cdv.yml`, généré depuis le
  `kong.yml` officiel par `make-kong-cdv.sh`, à relancer après une mise à jour de Supabase) et dans Traefik.
- Non installés car inutilisés par l'application : Realtime, Edge Functions, imgproxy, Supavisor, Logflare.
- Images épinglées : postgres 17.6.1.136, gotrue v2.199.0, postgrest v14.18, storage-api v1.98.7,
  postgres-meta v0.100.1, studio 2026.11.30-sha-2135b29, kong 3.9.5.

Studio : `ssh -L 3110:127.0.0.1:3110 root@76.13.44.177` puis http://localhost:3110 (identifiants `DASHBOARD_*`
dans `/opt/carrosserie-cdv-app/supabase/.env`).

## 2. Installation (déjà faite le 2026-12-20)

```bash
cd /opt/carrosserie-cdv-app/supabase        # copie de supabase/docker + docker-compose.cdv.yml
docker compose up -d                        # COMPOSE_FILE=docker-compose.yml:docker-compose.kong.yml:docker-compose.cdv.yml
/opt/carrosserie-cdv-app/db/migrate.sh      # migrations Drizzle 0000→0025, une seule fois chacune (cdv_ops.applied_migrations)
docker exec -i cdvapp-sb-db psql -U postgres -h localhost -d postgres < /opt/carrosserie-cdv-app/db/bootstrap.sql
/opt/carrosserie-cdv-app/scripts/enable-supabase-proxy.sh   # quand le DNS « supabase » existe
```

`bootstrap.sql` crée les buckets privés `dossiers`, `achats`, `archives` (créés par Lovable hors migrations) et
rétablit `SELECT` sur `quotes`/`invoices` pour `authenticated` : la migration 0004 s'appuie sur les privilèges par
défaut de l'hébergé, que la distribution self-hosted révoque (`volumes/db/privileges.sql`). La RLS reste la règle.

## 3. Migration des données

> **Situation au 2026-12-20 : la base Lovable Cloud ne contient aucune donnée** (confirmé par le propriétaire).
> API publiée le 2026-12-20 sur https://supabase.carrosserie-cdv.fr (certificat Let's Encrypt, Studio et `/auth/v1/admin` bloqués).
> Aucune migration de données n'est nécessaire : bascule avec `scripts/cutover.sh <ref> --confirm BASCULER --source-vide`,
> puis invitation du premier Super Admin : `db/invite-user.sh <email> super_admin "Nom"` (il choisit son mot de passe).
> Inscriptions publiques fermées : les administrateurs créent et invitent les collaborateurs dans l'application, rubrique Utilisateurs (§12).
> L'outillage ci-dessous reste disponible si des données apparaissent côté Lovable avant la bascule
> (Lovable ne fournit ni chaîne de connexion ni clé `service_role` : passer alors par l'export
> « Export project data » de Lovable, qui inclut les utilisateurs et leurs hashs, et l'onglet Storage pour les fichiers).

| Étape | Commande | Effet |
|---|---|---|
| Répétition (fictive) | `db/migration-rehearsal.sh` | source simulée → cible jetable, comparaisons |
| Première migration | `db/dry-run-real-source.sh` | source **réelle** (lecture seule) → instance jetable, rapport `logs/dry-run-*` |
| Bascule | `scripts/cutover.sh <ref> --confirm BASCULER` | maintenance, sauvegarde, migration finale, variables, déploiement |

`db/migrate-from-source.sh` : refuse une cible non vide ; compare le schéma `public` source/cible (arrêt si écart :
migration non jouée en production) ; copie `public` (données + séquences), `auth.users`/`auth.identities`
(UUID et **hashs bcrypt** conservés), paramètres des buckets, puis chaque fichier Storage par l'API (chemins,
propriétaire, dates et métadonnées conservés, SHA-256 comparés) ; triggers désactivés pendant le chargement (les
factures ne sont ni réémises ni renumérotées) ; compare enfin les comptages, séquences et numéros de factures.

Accès nécessaires (`/opt/carrosserie-cdv-app/shared/source.env`, chmod 600) : `SOURCE_DB_URL` (lecture `public`,
`auth`, `storage`), `SOURCE_URL`, `SOURCE_SERVICE_KEY`. Sans accès PostgreSQL, les hashs de mots de passe ne sont
pas exportables : chaque utilisateur devra alors définir un nouveau mot de passe (« Mot de passe oublié »).

Conséquences : toutes les sessions existantes sont invalidées (nouveau secret JWT) ; les comptes créés via
« Continuer avec Google/Lovable » n'ont pas de mot de passe et doivent utiliser « Mot de passe oublié » tant que
Google OAuth n'est pas configuré dans GoTrue (`GOOGLE_ENABLED`, `GOOGLE_CLIENT_ID`, `GOOGLE_SECRET`).

## 4. Variables d'environnement

Bundle client (`shared/build.env`, **public**) : `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (clé `anon`),
`VITE_SUPABASE_PROJECT_ID`, `VITE_AUTH_GOOGLE_ENABLED` (`true` seulement si Google est configuré dans GoTrue).
Jamais de clé `service_role` dans une variable `VITE_*`.

Serveur (`shared/app.env`, 640 root:cdvapp) : `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`,
`SMTP_*` (boîte Hostinger, prioritaire sur Brevo ; voir `deploy/vps/documenso.env.example`), `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`, `BREVO_SANDBOX`, `BREVO_TEST_RECIPIENT`,
`DOCUMENSO_*` (signature en ligne, voir `docs/electronic-signature.md`),
`AI_REVIEW_ENABLED`, `AI_PROVIDER`, `DEEPSEEK_API_KEY`, `DEEPSEEK_BASE_URL`, `DEEPSEEK_MODEL`, `AI_TIMEOUT_MS`,
`AI_MAX_RETRIES`, `AI_MAX_OUTPUT_TOKENS`, `AI_REVIEW_RATE_LIMIT`, `AI_REVIEW_RATE_WINDOW_MS`.
Jeux prêts pour la bascule et le retour : `shared/cutover/{app,build}.env.{selfhosted,lovable}`.

## 5. Revue IA (DeepSeek)

- `src/lib/ai/provider.server.ts` : interface `AiProvider` + `DeepSeekProvider` (API compatible OpenAI,
  `POST /chat/completions`, `response_format: json_object`, `thinking: {type: "disabled"}`), timeout, 2 nouvelles
  tentatives avec backoff sur 429/5xx/réponse vide, erreurs typées (401 clé, 402 solde, 429 limite), plafond de
  tokens, journal JSON (latence, tokens, sans contenu métier). Changer de modèle : `DEEPSEEK_MODEL`.
- Modèle par défaut `deepseek-flash` (doc officielle consultée le 2026-12-20 : 0,15–0,30 $/M tokens en entrée,
  0,60–1,20 $/M en sortie) : une revue ≈ 1–2 k tokens, soit moins de 0,01 € par revue.
- `src/lib/quote-review.server.ts` : données **minimisées** (ni nom, adresse, e-mail, téléphone, immatriculation,
  VIN, véhicule, numéro de devis ; libellés expurgés), réponse validée par Zod, limite par utilisateur (10 / 10 min),
  rôle accueil/responsable vérifié par la base. La sortie reste consultative : aucun appel d'écriture.
- **Désactivée par défaut** (`AI_REVIEW_ENABLED=false`). Avant activation sur données réelles : la politique de
  confidentialité DeepSeek (10/02/2026) indique un traitement et un stockage en République populaire de Chine, sans
  accord de sous-traitance (DPA) ni mécanisme de transfert nommé ; une analyse RGPD (art. 28 et 44 s.) est requise.

## 6. E-mails (Brevo)

Les envois passaient par `connector-gateway.lovable.dev` (clé Lovable + clé Brevo). Ils utilisent désormais
`https://api.brevo.com/v3` avec l'en-tête `api-key` (`src/lib/brevo.server.ts`), mêmes contenus, mêmes états
(Envoyé / Échec / Résultat à vérifier, anti-doublon). Recette sans client réel : `BREVO_SANDBOX=true`
(Brevo valide sans délivrer) et/ou `BREVO_TEST_RECIPIENT`. E-mails d'authentification (GoTrue) : SMTP Brevo
`smtp-relay.brevo.com:587` à renseigner (`SMTP_*` dans `supabase/.env`). Vérifier SPF/DKIM/DMARC du domaine.
E-mails d'authentification en français : modèles `deploy/vps/supabase/mail-templates/*.html` (copiés dans
`supabase/volumes/mail-templates`, servis au seul conteneur auth par `cdvapp-sb-mail-templates`, sans port publié),
objets dans `docker-compose.cdv.yml` (`GOTRUE_MAILER_SUBJECTS_*`). Après modification : `docker compose up -d auth`.

## 7. Sauvegardes et restauration

- `carrosserie-cdv-app-backup.timer` (03:55) → `db/backup.sh` → `backups/supabase/<date>-<daily|weekly|monthly>/` :
  `public+cdv_ops.dump`, `auth-storage.dump`, `app-ddl.sql` (trigger `auth.users` et politiques `storage.objects`),
  `storage-files.tar.zst`, `config.tar.gz.gpg` (AES-256), `MANIFEST.txt` (comptages, séquences, SHA-256).
  Rétention 7/4/3. Copie hors VPS chiffrée si `OFFSITE_CMD` est défini (`shared/backup.env`).
- `carrosserie-cdv-app-backup-check.timer` (08:00, 20:00) : alerte (journal `err`, e-mail Brevo si `ALERT_EMAIL`)
  si la dernière sauvegarde a échoué ou a plus de 26 h.
- `carrosserie-cdv-app-restore-test.timer` (le 2 du mois) → `db/restore-test.sh` : restauration réelle dans une
  instance jetable et comparaisons (validée le 2026-12-20 : comptages, SHA-256, connexion par mot de passe,
  numérotation 43→44). Restauration de production : `db/restore.sh <sauvegarde> cdvapp-sb-db <volumes>` (refuse une cible non vide).
- **RPO 24 h** (sauvegarde quotidienne). **RTO ≈ 30 min** (instance + restauration ≈ 1 min pour le volume actuel,
  plus vérifications). La passphrase `/root/.config/carrosserie-cdv-app/backup.passphrase` doit être conservée hors VPS.

## 8. Déploiement et retour arrière

- `scripts/deploy.sh <ref>` : `shared/build.env` → `.env.production.local` (prioritaire sur le `.env` versionné),
  images Lovable (`/__l5e/...`) copiées depuis un cache local avant le build, tests, `tsc`, build `node-server`,
  release immuable, bascule atomique, healthcheck, retour automatique si KO.
- `scripts/rollback.sh previous|<release>` : version applicative précédente.
- `scripts/rollback-cutover.sh --before-reopen` : retour complet à Lovable Cloud (variables + dernière release
  Lovable). Après réouverture des écritures sur le self-hosted : réconcilier d'abord les données créées.
- `scripts/maintenance.sh on|off` : page 503 pendant la bascule.

## 9. Ressources VPS (mesurées le 2026-12-20)

RAM ≈ 760 Mio pour la pile Supabase (plafonds : db 2 Gio, studio 768 Mio, kong/storage 512 Mio, autres 256 Mio),
≈ 40 Mio pour le serveur Node ; CPU négligeable au repos ; images ≈ 5,8 Go ; données < 100 Mo aujourd'hui.

## 10. Dépendances Lovable restantes

- Build : `@lovable.dev/vite-tanstack-config` (outil de build, aucune exécution en production).
- `src/integrations/lovable` et `@lovable.dev/cloud-auth-js` : fichiers générés, plus importés, absents du build (contrôlé par `smoke-release.sh`).
- Import d'expertise : la lecture automatique appelait `@lovable.dev/ai-gateway` (modèle `openai/gpt-6-astra`, clé `LOVABLE_API_KEY`
  absente du VPS). Appel et paquet retirés : l'original est joint au dossier et les lignes se saisissent à la main.
  Consignes et schéma d'extraction réutilisables : `git show c75c4ab:src/lib/expertise.server.ts`.
- Remplacement étudié (décision du propriétaire requise, un rapport contient des données personnelles) :
  1. DeepSeek, déjà configuré : lit PDF et images d'après sa documentation, mais mêmes réserves RGPD qu'au §5 ;
  2. Mistral OCR, point d'accès européen, champs extraits selon un schéma JSON : nouveau service payant, environ 5 $ les
     1 000 pages (tarif public de décembre 2026), accord de sous-traitance à vérifier ;
  3. OCR local : pas de transfert de données, mais ni outil ni modèle installé et qualité non évaluée.
- Images du logo : CDN Lovable contacté uniquement au déploiement si le cache local `shared/assets` est vide.
- `previewAuthStorage.ts` / `lovable-error-reporting.ts` : inactifs hors domaines Lovable.

## 11. Accès privé et authentification

- **Refus par défaut** : `beforeLoad` de `src/routes/__root.tsx` appelle `getAccess` (serveur) avant tout rendu : session
  vérifiée par GoTrue, puis rôle lu dans `user_roles`. Seules `/connexion`, `/reset-password` et `/auth/callback` sont publiques.
  Service injoignable, compte sans rôle ou erreur : page de connexion, jamais de contenu métier.
- **Fonctions serveur** : `requireStaff` (401 sans jeton valide, 403 sans rôle). **Données** : RLS et RPC, inchangées.
- **Session** : cookies `cdv-auth*` (Secure en HTTPS, SameSite=Lax). Ils ne sont pas HttpOnly : le navigateur appelle
  directement l'API Supabase avec le jeton de l'utilisateur.
- **Démonstration** : constante de compilation `DEMO_BUILD` (développement local, `VITE_DEMO_MODE=true`), éliminée du build.
- `deploy.sh` exécute `smoke-release.sh` avant la bascule : une version qui ouvre une page sans session n'est pas déployée.

### Activer Google

1. Google Cloud Console → *API et services* → *Écran de consentement* : application « Carrosserie de Vendeville », domaine
   autorisé `carrosserie-cdv.fr`, accueil `https://app.carrosserie-cdv.fr`, portées `email`, `profile`, `openid`.
   En mode « Test », ajouter chaque collaborateur comme utilisateur de test ; sinon publier l'application.
2. *Identifiants* → *ID client OAuth* → *Application Web* :
   - origine JavaScript : `https://app.carrosserie-cdv.fr`
   - URI de redirection : `https://supabase.carrosserie-cdv.fr/auth/v1/callback`
3. Dans `/opt/carrosserie-cdv-app/supabase/.env` (600, jamais dans Git) : `GOOGLE_ENABLED=true`, `GOOGLE_CLIENT_ID=…`,
   `GOOGLE_SECRET=…`, puis `docker compose up -d --no-deps auth`.
4. `VITE_AUTH_GOOGLE_ENABLED=true` dans `shared/build.env` et `shared/cutover/build.env.selfhosted`, puis `FORCE=1 scripts/deploy.sh <ref>`.

Une adresse Google non invitée est refusée par GoTrue (`GOTRUE_DISABLE_SIGNUP=true`) ; une adresse invitée est rattachée au compte existant.

## 12. Utilisateurs, rôles et permissions

Rubrique **Utilisateurs** (`/utilisateurs`), visible des administrateurs. Un compte = un rôle (`user_roles`, une ligne par compte).

| Fonctionnalité | Super Admin | Administrateur | Réceptionniste | Chef d'atelier | Mécanicien / Carrossier / Peintre |
|---|---|---|---|---|---|
| Valeur en base | `super_admin` | `responsable` | `accueil` | `chef_atelier` | `technicien` / `carrossier` / `peintre` |
| Utilisateurs | Oui | Comptes opérationnels | Non | Non | Non |
| Clients | Oui | Oui | Oui | Lecture | Non |
| Rendez-vous | Oui | Oui | Oui | Oui | Les siens, lecture |
| Dossiers véhicules | Oui | Oui | Oui | Oui | Affectés |
| Affectation | Oui | Oui | Non | Oui | Non |
| Mise à jour des interventions | Oui | Oui | Non | Oui | Affectées |
| Devis et factures | Oui | Oui | Lecture | Non | Non |
| Contrôle qualité | Oui | Oui | Non | Oui | Non |
| Pièces : achats et stock | Oui | Oui | Oui | Demandes | Ses demandes |
| Rentabilité, objectifs, tarifs, horaires | Oui | Oui | Non (lecture tarifs et horaires) | Non | Non |
| Tableau de bord | Global | Global | Dossiers | Atelier | Ses interventions |

- La configuration technique (serveur, secrets, sauvegardes) n'a pas d'écran : elle reste sur le serveur.
- Contrôles : RLS et RPC (migrations 0023 et 0024). `check_staff_action` interdit à un administrateur de toucher à un
  administrateur ou à un Super Admin, et à quiconque de modifier son propre compte.
- **Désactivation** : dans une même transaction, droits retirés, connexion bloquée (`banned_until`), sessions et liens supprimés.
- **Dernier Super Admin actif** : protégé par un trigger, y compris contre un script ou une suppression de compte.
- **Journal** : `role_changes`, affiché en bas de la rubrique ; non modifiable par l'application.
- **Variables serveur** (`shared/app.env`) : `SUPABASE_ADMIN_URL=http://127.0.0.1:3110` (l'adresse publique refuse
  `/auth/v1/admin` et `/auth/v1/invite`) et `SUPABASE_SERVICE_ROLE_KEY`. Jamais de variable `VITE_*`.

### Mise en production et retour arrière

1. `db/backup.sh` ; 2. `db/migrate.sh --dry-run <dépôt>` puis `db/migrate.sh <dépôt>` ; 3. `scripts/deploy.sh <ref>`.

Retour arrière : `scripts/rollback.sh previous`, puis `db/rollback-rbac.sql` (les anciennes versions ne connaissent que trois rôles).
Les migrations ne sont pas annulées ; les comptes désactivés le restent. En revenant ensuite à une version RBAC, la migration 0024 n'est
pas rejouée : redonner leur rôle aux Super Admin avec `db/grant-role.sh <email> super_admin`.
Entre la migration et la mise en service, garder `scripts/maintenance.sh on` : l'ancienne version ne connaît pas `super_admin`.

## 13. Intégration continue

`.github/workflows/ci.yml`, sur chaque PR et sur `main` : types, tests unitaires, build, accès anonyme fermé, puis migrations et
tests de permissions sur un Supabase jetable. Aucun secret GitHub. La CI ne déploie pas : la mise en production reste
`scripts/deploy.sh main` sur le VPS, après accord du propriétaire.

## États des lieux (migration 0025)

- Tables `inspections`, `inspection_photos`, `inspection_signatures`, `inspection_events`, `inspection_emails`, `inspection_checklist`, et
  numéro de dossier `cases.number` attribué aux dossiers existants par ordre de création. Lecture réservée à l'accueil, au chef d'atelier et
  à l'administration ; aucune écriture directe, y compris avec `service_role` (`bootstrap.sql` retire ces droits après son `GRANT ALL`).
- Bucket privé `etats-des-lieux` (JPEG et PDF, 25 Mio), créé par la migration et compris dans `backup.sh` / `restore.sh`.
- Signature : la base fige le contenu, l'identité, le consentement, l'heure et une empreinte SHA-256, puis le serveur génère le PDF, le dépose
  et enregistre son empreinte. Si le PDF échoue, la signature reste valable et le bouton « Préparer le PDF signé » relance la génération.
- C'est un tracé recueilli dans l'application, pas une signature électronique qualifiée. `inspection_signatures.provider` et
  `provider_reference` sont prévus pour un prestataire.
- E-mails : mêmes réglages Brevo que les devis (`BREVO_SANDBOX` compris). Un PDF de plus de 3,9 Mo n'est pas envoyé, il reste téléchargeable.

Retour arrière : `scripts/rollback.sh previous`. La migration n'ajoute que des objets : l'ancienne version de l'application fonctionne sans y
toucher, et les fiches déjà signées restent en base.

## Pilotage de l'atelier (migration 0026)

- Tables ajoutées : `task_categories`, `case_members`, `task_members`, `task_dependencies`, `task_comments`, `task_time_log`,
  `assignment_log`, `notification_reads`. Colonnes ajoutées à `cases`, `tasks` et `notifications`. Aucune suppression, aucun statut renommé.
- Aucune écriture directe, y compris avec `service_role` : `bootstrap.sql` retire ces droits après son `GRANT ALL`.
- Photos et documents d'intervention : bucket `dossiers`, sous `<dossier>/interventions/<intervention>/`, compris dans les sauvegardes.
- Aucun nouvel e-mail ni SMS. Depuis la migration 0027, l'e-mail « véhicule prêt » part après le contrôle qualité conforme.

| Action | Administrateur | Chef d'atelier | Accueil | Technicien |
| --- | --- | --- | --- | --- |
| Responsable, équipe, technicien, renforts | oui | oui | non | non |
| Créer une intervention, dates, priorité | oui | oui | oui, sans affecter | non |
| Démarrer, mettre en pause, signaler un blocage | oui | oui | non | les siennes |
| Terminer | oui | oui | non | s'il est technicien principal |
| Valider, rouvrir, corriger un temps | oui | oui | non | non |
| Commentaires et photos | oui | oui | oui | les siennes |
| Contrôle qualité | oui | oui | non | non |
| Dérogation de restitution, catégories, spécialités | oui | non | non | non |

### Mise en production et retour arrière

1. `db/backup.sh`, puis noter le nom de la sauvegarde.
2. Copier `deploy/vps/db/bootstrap.sql` et `integration-test.sh` dans `/opt/carrosserie-cdv-app/db/` : une réinstallation future garde ainsi
   les tables fermées en écriture. La migration retire elle-même ces droits, inutile de rejouer `bootstrap.sql`.
3. `db/migrate.sh --dry-run <dépôt>`, puis `db/migrate.sh <dépôt>`.
4. `scripts/deploy.sh`, puis contrôle des pages et des droits.

Retour arrière : `scripts/rollback.sh previous`, sans toucher à la base. L'ancienne version a été testée sur la base migrée. Une intervention
« Bloquée » y garde ce libellé, et les renforts, commentaires et temps par personne restent en base sans être affichés. `db/restore.sh` ne sert
qu'en cas de perte de données.

## Contrôle qualité, spécialités et aide (migration 0027)

Parcours : travaux terminés → « En attente de contrôle qualité » → contrôle par le chef d'atelier ou un administrateur → « Prêt à restituer »
et e-mail au client → état des lieux de sortie signé, qui enregistre la restitution.

- `quality_check` est la seule écriture. Conforme : véhicule prêt, un e-mail au plus par dossier (`claim_ready_email` verrouille le dossier).
  Non conforme : motif obligatoire, photos facultatives (`<dossier>/controle/` dans le bucket `dossiers`), intervention rouverte ou corrective ; aucun e-mail.
- Après un e-mail envoyé, une reprise des travaux n'en déclenche pas un second : l'écran demande de prévenir le client autrement.
- Seule la signature de l'état des lieux de sortie enregistre la restitution, sauf dérogation motivée d'un administrateur.
- `staff_skills` : les spécialités trient les listes d'affectation, elles ne donnent aucun droit.
- `/aide` : captures dans `public/aide-images`, faites avec des données fictives. Les refaire quand un écran change.
- Tables ajoutées : `quality_checks`, `staff_skills`, en lecture seule pour tous les rôles, `service_role` compris. Aucune colonne modifiée ; les contrôles
  déjà validés sont repris dans l'historique.

Effet immédiat de la migration : un véhicule dont les travaux sont finis mais non contrôlés passe de « Prêt à restituer » à « En attente de contrôle qualité ».

Mise en production : mêmes étapes que pour la migration 0026 (sauvegarde, copie de `bootstrap.sql` et `integration-test.sh`, `migrate.sh --dry-run`,
`migrate.sh`, `deploy.sh`).

Retour arrière : `scripts/rollback.sh previous`, sans toucher à la base. L'ancienne version, testée sur la base migrée, n'envoie plus d'e-mail
automatique : l'accueil l'envoie depuis le dossier après le contrôle. Son bouton « Enregistrer la restitution » renvoie vers l'état des lieux de sortie.

## Parcours unique du véhicule (migrations 0028 à 0033)

- Une réception, un dossier : état des lieux d'entrée obligatoire, puis transmission à l'atelier (la dispense a été supprimée par la migration 0034).
- Contrôle qualité et restitution sont séparés : `inspection_checklist.phase` vaut `controle` ou `sortie`. Une sortie après contrôle validé ne redemande que les points `sortie`.
- Restitution physique (`cases.returned_at`) et clôture administrative (`cases.closed_at`) sont distinctes. Un dossier rendu avec un solde reste dans « Livraison ». La clôture avec solde est réservée à l'administrateur, avec motif.
- À la migration, les dossiers déjà rendus et sans somme due sont marqués clos. Les dossiers ouverts sans état des lieux d'entrée en sont dispensés.
- Anciennes adresses conservées par redirection : `/interventions`, `/planning`, `/equipe`, `/?status=…`.
- Retour arrière : les migrations n'ajoutent que des colonnes, tables et fonctions ; l'image précédente fonctionne sur la base migrée.

## Devis accepté avant réception (migration 0034)

Parcours : [workflow-atelier.md](workflow-atelier.md). Règles : [quote-approval-rules.md](quote-approval-rules.md) et [vehicle-reception-process.md](vehicle-reception-process.md).

- La migration ajoute des colonnes, des fonctions et des déclencheurs. Aucune colonne existante n'est modifiée ; les véhicules dont la présence est prouvée sont marqués « historique ».
- Aucun service, secret ni e-mail automatique nouveau.

### Mise en production et retour arrière

1. Sauvegarde complète, puis lecture du rapport d'anomalies.
2. `db/migrate.sh --dry-run`, puis la migration 0034, puis l'application (elle a besoin de la migration).
3. Contrôle : statuts des dossiers ouverts, un dossier sans accord (bouton grisé), un véhicule présent (travaux possibles).
4. Retour arrière : `scripts/rollback.sh previous`. La version précédente fonctionne sur la base migrée (vérifié), et **la règle reste appliquée par la base** : ses anciens boutons affichent alors le refus. La migration n'est pas défaite ; la restauration de la sauvegarde ne sert qu'en cas de données abîmées.
