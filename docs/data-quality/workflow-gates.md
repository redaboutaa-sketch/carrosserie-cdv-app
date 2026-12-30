# Contrôles à chaque étape

`gate_issues(dossier, étape)` est la seule définition. `assert_gate` l’applique ; une étape reprend les règles des étapes précédentes.

| Étape | Ce qui est contrôlé | Point de contrôle |
|---|---|---|
| 1. Client | identité, téléphone, e-mail, pays ; raison sociale et SIRET pour un professionnel | `save_customer` |
| 2. Véhicule | client, immatriculation, marque, modèle | `save_vehicle`, `receive_vehicle` |
| 3. Finalisation du devis | adresse, motif, prise en charge ; dommages décrits et photo pour la carrosserie ; assurance si elle paie | `quote_issues` |
| 4. Envoi | devis finalisé, adresse non rejetée, une seule demande en cours | `claim_quote_send`, `guard_signature_recipient` |
| 5. Acceptation | signature en ligne vérifiée, ou accord manuel avec justificatif : inchangé | `quote_action`, `signature_accept` |
| 6. Réception | **devis accepté**, puis VIN, première immatriculation, énergie, couleur, kilométrage cohérent | `reception_check`, `sign_inspection` |
| 7. Démarrage | réception signée, code peinture pour peindre, franchise et accord de l’assurance si elle paie | `start_refusal`, `guard_task_start` |
| 8. Contrôle qualité | travaux terminés et affectés, tous les points communs renseignés | `quality_check` |
| 9. Facture et restitution | client et adresse complets, montant conforme au devis accepté ; règles de livraison existantes. Le paiement intégral n’est pas exigé | `invoice_draft_action`, `case_action('return')` |

## Exceptions

`grant_exception` : administrateur seulement, motif de 10 caractères au moins, justificatif facultatif, valable pour un dossier et une règle. L’exception se retire mais ne s’efface pas. Seules les règles marquées « Oui » dans la matrice l’acceptent.

**Jamais d’exception** pour le devis accepté avant réception, la signature ou la preuve d’acceptation : `reception_check` ne lit pas les exceptions.

## Véhicules déjà à l’atelier

Les dossiers déjà réceptionnés lors de la migration portent `quality_grace` : les manques sont affichés, les travaux ne sont pas arrêtés. Les règles antérieures continuent de s’appliquer.
