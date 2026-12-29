# Réception d'un véhicule

## Conditions

`reception_check(dossier)` est la seule définition. Elle vérifie que :

1. le dossier existe et n'est pas clos ;
2. le véhicule n'est pas déjà réceptionné pour ce dossier ;
3. la plaque correspond à la fiche du véhicule relié ;
4. le devis initial **de ce dossier** est accepté.

Un devis d'un autre véhicule ou d'une réparation précédente ne compte pas. Il n'existe pas de dérogation : `waive_reception` refuse toujours.

## Étapes

1. **Planifier.** Une estimation est possible à tout moment. Un créneau de réception est provisoire avant l'accord et ne donne aucun droit ; il se confirme après.
2. **Commencer.** « Réceptionner le véhicule » ouvre l'état des lieux d'entrée. Un refus est inscrit au dossier avec son auteur.
3. **Signer.** La signature vérifie à nouveau le devis et enregistre, dans la même transaction : date, collaborateur, devis et fiche. C'est l'entrée du véhicule. Une fiche incomplète n'est pas signable.
4. **Transmettre** à l'atelier.

Qui : accueil, service administratif, chef d'atelier, administrateurs.

## Annulation au même moment

La signature et l'annulation du devis verrouillent le dossier puis le devis, dans cet ordre. L'une attend l'autre : soit le véhicule est reçu et l'annulation est refusée, soit le devis est annulé et la réception est refusée.

## Protections

| Passage | Protection |
|---|---|
| Écran | bouton grisé et motif affiché |
| `start_inspection`, `sign_inspection`, `plan_visit` | `assert_reception` |
| Écriture directe dans `cases`, clé de service comprise | déclencheur `guard_case_reception` |
| Démarrage d'une intervention, chronomètre | `guard_task_start`, `guard_task_time` |
| Restitution d'un véhicule jamais reçu | refusée ; le dossier se classe sans suite |

Limite connue : un appel direct à l'API est refusé, mais son refus n'est pas inscrit au dossier, car la transaction est annulée. Les tentatives depuis l'application le sont.

## Dossiers antérieurs

La migration 0034 marque « historique » les véhicules dont la présence est prouvée : état des lieux d'entrée signé, travaux commencés ou véhicule rendu. La date vient de la signature ; sans signature, elle reste vide. Leurs travaux continuent. Les autres dossiers redeviennent « véhicule attendu ». Aucune colonne existante n'est modifiée et aucun accord n'est créé.

### Régularisation, dossier par dossier, après validation du responsable

- **Présent sans devis accepté** (« Devis à régulariser ») : établir le devis initial et enregistrer l'accord réel du client.
- **Présent, accord sans justificatif** : retrouver la preuve et la joindre aux documents du dossier. L'accord d'origine n'est pas réécrit.
- **Attendu alors que le véhicule est réellement là** : enregistrer l'accord, puis faire l'état des lieux d'entrée à la date du jour.
- **Attendu, état des lieux commencé** : le brouillon est conservé et se reprend après l'accord.
- **Sans suite** : classer avec un motif.
