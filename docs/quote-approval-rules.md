# Règles d'acceptation d'un devis

## Ce qui vaut accord

Un devis envoyé, reçu ou consulté n'est **pas** accepté. L'accord est enregistré par le service administratif ou un administrateur, avec :

- le nom de la personne qui accepte ;
- la date et l'heure (ni dans le futur, ni avant le devis) ;
- le mode : signature, e-mail ou courrier ;
- un justificatif, PDF ou photo, rangé dans les documents privés du dossier.

La base ajoute le numéro et la version du devis, le montant TTC accepté, le collaborateur et l'heure d'enregistrement. Un accord enregistré ne se modifie plus.

Un accord par téléphone n'est pas retenu : demandez une confirmation par e-mail.

## Validité

Le devis est valable 30 jours, comme l'annonce le PDF. L'accord doit être donné dans ce délai. Un devis accepté à temps reste valable jusqu'à son annulation ou son remplacement.

## Changement après l'accord

Un devis envoyé ou accepté n'est plus modifiable. « Préparer une nouvelle version » crée un brouillon (`D-2026-0012-V2`), garde l'ancienne version avec son accord, et demande un nouvel accord. Un rendez-vous de réception confirmé redevient provisoire et l'équipe est prévenue.

Une fois le véhicule réceptionné, le devis initial est figé : on passe par un devis complémentaire.

## Devis fait dans un autre logiciel

« Devis fait dans un autre logiciel » reprend la référence, le montant hors taxes et l'accord avec son justificatif. L'ancienne validation sans devis (`case_action('quote')`) est refusée.

## Où la règle est appliquée

| Niveau | Élément |
|---|---|
| Table `quotes` | déclencheur `guard_quote` : transitions, accord complet, contenu figé |
| Fonction `quote_action` | `accept`, `refuse`, `cancel`, `revise`, `external` |
| Dossier | `current_quote` et `quote_state_of` : devis qui fait foi et son état |

Le déclencheur vaut aussi pour la clé de service.
