# Matrice des champs obligatoires

**À valider par le responsable avant toute mise en production.** Source : table `data_rules`. L’étape est celle à partir de laquelle la règle bloque ; 0 = simple conseil.

Étapes : 1 création du client · 2 création du véhicule · 3 finalisation du devis · 4 envoi · 5 acceptation · 6 réception · 7 démarrage des travaux · 8 contrôle qualité · 9 facturation et restitution.

| Règle | Libellé | Champ | Condition | Étape | Message | Exception possible |
|---|---|---|---|---|---|---|
| client.nom | Nom | client.last_name | Toujours | 1 | Renseignez le nom du client | Non |
| client.prenom | Prénom | client.first_name | Toujours | 1 | Renseignez le prénom du client | Non |
| client.telephone | Téléphone | client.phone | Toujours | 1 | Renseignez un numéro de téléphone valide | Non |
| client.email | E-mail | client.email | Toujours | 1 | Renseignez une adresse e-mail valide | Non |
| client.pays | Pays | client.country | Toujours | 1 | Choisissez le pays du client | Non |
| client.societe | Raison sociale | client.company | Client professionnel | 1 | Renseignez la raison sociale | Non |
| client.siret | SIRET | client.siret | Client professionnel établi en France | 1 | Renseignez un numéro SIRET valide (14 chiffres) | Non |
| client.tva | N° de TVA | client.vat_number | Client professionnel | 0 | N° de TVA intracommunautaire à renseigner si l’entreprise est assujettie | Non |
| client.adresse | Adresse complète | client.address | Toujours | 3 | Complétez l’adresse du client : voie, code postal, ville et pays | Non |
| client.doublon | Doublon de client | client.name | Toujours | 0 | Une autre fiche a le même téléphone, e-mail ou SIRET | Non |
| client.email_verifie | E-mail vérifié | client.email | Toujours | 0 | L’adresse e-mail n’a pas encore été confirmée par un code | Non |
| vehicule.immatriculation | Immatriculation | vehicule.plate | Toujours | 2 | Immatriculation non reconnue : corrigez-la ou indiquez le cas particulier et son motif | Non |
| vehicule.marque | Marque | vehicule.brand | Toujours | 2 | Renseignez la marque | Non |
| vehicule.modele | Modèle | vehicule.model | Toujours | 2 | Renseignez le modèle | Non |
| vehicule.vin | VIN (facultatif) | vehicule.vin | VIN renseigné | 6 | Le VIN comporte 17 caractères, sans I, O ni Q : corrigez-le ou laissez le champ vide | Non |
| vehicule.mise_en_circulation | Première immatriculation | vehicule.first_registration | Véhicule immatriculé | 6 | Renseignez la date de première immatriculation | Non |
| vehicule.energie | Énergie | vehicule.energy | Toujours | 6 | Choisissez l’énergie du véhicule | Non |
| vehicule.couleur | Couleur | vehicule.color | Toujours | 6 | Renseignez la couleur du véhicule | Non |
| vehicule.code_peinture | Code peinture | vehicule.paint_code | Travaux de peinture | 7 | Relevez le code peinture avant de peindre | Oui |
| vehicule.vin_doublon | VIN en double | vehicule.vin | VIN renseigné | 6 | Ce VIN figure déjà sur une autre fiche véhicule | Non |
| dossier.client | Client du dossier | dossier.customer_id | Toujours | 3 | Confirmez le client du dossier | Non |
| dossier.vehicule | Véhicule du dossier | dossier.vehicle_id | Toujours | 3 | Reliez le dossier à sa fiche véhicule | Non |
| dossier.motif | Motif | dossier.reason | Toujours | 3 | Renseignez le motif de la demande | Non |
| dossier.dommages | Description des dommages | dossier.damage | Devis de carrosserie | 3 | Décrivez les dommages constatés | Oui |
| dossier.photos | Photos des dommages | dossier.photos | Devis de carrosserie | 3 | Ajoutez au moins une photo des dommages | Oui |
| dossier.prise_en_charge | Mode de prise en charge | dossier.care_mode | Toujours | 3 | Choisissez qui prend en charge les réparations | Non |
| dossier.assureur | Compagnie d’assurance | dossier.claim.insurer | Assurance ou prise en charge mixte | 3 | Renseignez la compagnie d’assurance | Non |
| dossier.sinistre | N° de sinistre | dossier.claim.number | Assurance ou prise en charge mixte | 3 | Renseignez le numéro de sinistre | Oui |
| dossier.date_sinistre | Date du sinistre | dossier.claim.date | Assurance ou prise en charge mixte | 3 | Renseignez la date du sinistre | Non |
| dossier.repartition | Franchise et répartition | dossier.claim.split | Assurance ou prise en charge mixte | 7 | Précisez la franchise et la part de l’assurance | Non |
| dossier.accord_assurance | Accord de prise en charge | dossier.claim.approval | Assurance ou prise en charge mixte | 7 | L’accord de prise en charge de l’assurance n’est pas enregistré | Oui |
| dossier.kilometrage | Kilométrage | dossier.mileage | Toujours | 6 | Relevez le kilométrage à la réception | Non |
| dossier.kilometrage_baisse | Kilométrage cohérent | dossier.mileage | Toujours | 6 | Le kilométrage est inférieur au dernier relevé connu : corrigez-le ou justifiez-le | Oui |
| dossier.affectation | Interventions affectées | dossier.tasks | Toujours | 8 | Chaque intervention doit avoir un technicien | Non |
| dossier.controle | Points de contrôle qualité | dossier.quality | Toujours | 8 | Renseignez tous les points du contrôle qualité | Non |
| dossier.facturation | Facture conforme au devis | dossier.billing | Facture issue d’un devis | 9 | Le montant facturé diffère du devis accepté : justifiez l’écart | Oui |
| devis.accepte | Devis accepté | devis.status | Toujours | 6 | Le devis doit être accepté par le client | Non |

## Où chaque règle est contrôlée

| Niveau | Contrôle |
|---|---|
| Écran | `customerErrors` et `vehicleErrors` (`src/lib/registry.ts`), erreur sous le champ |
| Serveur (fonctions PostgreSQL) | `save_customer`, `save_vehicle`, `receive_vehicle`, `quote_finalized`, `claim_quote_send`, `sign_inspection`, `task_action`, `quality_check`, `invoice_draft_action` |
| Base | contraintes de format et de longueur, clés étrangères, unicité de la plaque, verrous, déclencheurs de réception et de démarrage |

Aucun `NOT NULL` n’est ajouté sur les données historiques : une valeur manquante reste visible comme telle.

## Sans objet

Une règle dont la condition n’est pas remplie est « non applicable ». Elle ne compte pas dans l’indice : un client particulier n’est jamais pénalisé pour un SIRET absent, ni un dossier payé par le client pour un numéro de sinistre.
