# Audit des données existantes

L’audit a été fait en lecture seule, puis rejoué sur une copie isolée d’une sauvegarde, détruite ensuite. Le dépôt étant public, les chiffres de l’atelier ne figurent pas ici : ils sont remis au responsable et visibles dans le tableau « Qualité des données ».

## Ce que l’audit a établi sur le modèle

- Les employés ne pouvaient déjà pas écrire directement dans les tables ; en revanche, les fonctions acceptaient des valeurs refusées par les formulaires.
- Le nom du client tenait dans un seul champ ; pays, adresse de facturation et n° de TVA n’existaient pas.
- Rien ne signalait côté base un client en double ni un VIN déjà utilisé.
- Le dossier n’était relié au client qu’à travers le véhicule : un changement de propriétaire modifiait le client apparent d’un ancien dossier.
- Le contrôle qualité pouvait être validé sans aucun point renseigné par un appel direct.
- Une facture pouvait être émise sans adresse, ou pour un montant différent du devis accepté.

## Rejouer l’audit

```sql
SELECT rule, state, count(*) FROM customers c, customer_checks(c) k WHERE state NOT IN ('ok', 'sans_objet') GROUP BY 1, 2 ORDER BY 3 DESC;
SELECT rule, state, count(*) FROM vehicles v, vehicle_checks(v) k WHERE state NOT IN ('ok', 'sans_objet') GROUP BY 1, 2 ORDER BY 3 DESC;
SELECT rule, state, count(*) FROM cases c, case_checks(c) k WHERE c.returned_at IS NULL AND c.closed_at IS NULL AND state NOT IN ('ok', 'sans_objet') GROUP BY 1, 2 ORDER BY 3 DESC;
```

## Effet de la migration sur les données

Seul le lien vers le client est rempli, et seulement quand le nom du dossier est exactement celui du propriétaire de la fiche. Rien d’autre n’est modifié, déduit ou inventé.
