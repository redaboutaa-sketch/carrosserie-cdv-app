# Parcours d'un véhicule

Règle fondamentale : **un véhicule n'est réceptionné à l'atelier que si le devis de ce dossier est accepté par le client et reste valide.** Personne ne peut y déroger, administrateur compris.

Voir aussi [les règles du devis](quote-approval-rules.md) et [la réception](vehicle-reception-process.md).

## Deux moments à ne pas confondre

| | Dossier créé | Véhicule réceptionné |
|---|---|---|
| Quand | Le client appelle ou vient montrer les dommages | Le véhicule est laissé pour réparation |
| Condition | Aucune | Devis accepté et valide, état des lieux d'entrée signé |
| Compté à l'atelier | Non | Oui, jusqu'à la restitution |
| Travaux | Préparés, affectés, planifiés | Commencés, chronométrés |

## Statuts du dossier

Le statut est calculé, jamais saisi : `case_status` dans la base, `caseStatus` dans `src/lib/workshop.ts`. Les deux doivent rester identiques.

```mermaid
stateDiagram-v2
  state "Devis à préparer" as A
  state "Devis en préparation" as B
  state "En attente d'acceptation" as C
  state "Devis refusé ou expiré" as X
  state "Réception à planifier" as D
  state "Réception planifiée" as E
  state "En attente d'affectation" as F
  state "À planifier" as G
  state "En réparation" as H
  state "En attente de pièces / Bloqué" as P
  state "En attente de contrôle qualité" as Q
  state "Prêt à restituer" as R
  state "Restitué, puis clôturé" as S
  state "Classé sans suite" as Z
  [*] --> A
  A --> B
  B --> C: envoi
  B --> D: accord
  C --> D: accord du client
  C --> X: refus ou 30 jours
  X --> B: nouvelle version
  X --> Z
  D --> E: date confirmée
  D --> A: devis annulé
  D --> B: nouvelle version
  E --> A: devis annulé
  E --> B: nouvelle version
  D --> F: état des lieux signé
  E --> F: état des lieux signé
  F --> G
  G --> H
  H --> P
  P --> H
  H --> Q
  Q --> H: non conforme
  Q --> R: conforme
  R --> S
  S --> [*]
```

« Devis à régulariser » n'existe que pour un véhicule déjà présent avant cette règle et sans devis accepté.

Les statuts restent séparés : devis (`quotes.status`), dossier (calculé), présence (`cases.reception_origin`), interventions (`tasks.status`).

## Avant la réception

Les interventions tirées du devis accepté peuvent être créées, affectées et planifiées. Elles ne démarrent pas, aucun temps n'est compté, et le technicien les voit dans « À venir » avec la mention « Véhicule pas encore réceptionné ». La charge des collaborateurs ne les compte pas.

## Travaux supplémentaires après la réception

1. Le chef d'atelier ajoute l'intervention et coche « Travail supplémentaire, absent du devis accepté ».
2. Le service administratif crée un devis : il est automatiquement *complémentaire*.
3. Le chef d'atelier rattache les travaux aux lignes de ce devis.
4. Après l'accord du client, les travaux peuvent commencer.

Seuls ces travaux attendent. Le devis initial et la réception ne changent pas. Un refus retire les interventions jamais commencées, avec une trace dans l'historique.

## Accueil

- **Avant la réception** : devis à préparer, en préparation, en attente d'acceptation, refusés ou expirés, réceptions à planifier, réceptions planifiées.
- **Activité de l'atelier** : véhicules à l'atelier (reçus et non restitués), en attente d'affectation, en réparation, en attente de pièces, contrôles à faire, prêts à restituer.

## Notifications internes

Devis accepté, refusé, annulé, expiré ; réception planifiée, faite ou bloquée ; tentative de réception refusée (une par heure et par dossier) ; travail supplémentaire à chiffrer. Aucun nouvel e-mail ni SMS au client.
