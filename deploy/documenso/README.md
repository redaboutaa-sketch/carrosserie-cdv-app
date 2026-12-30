# Documenso modifié : textes juridiques et page d'annulation

L'instance https://signature.carrosserie-cdv.fr utilise [Documenso](https://github.com/documenso/documenso) Community v2.23.1, sous licence AGPL-3.0.
Conformément à l'article 13 de cette licence, voici la totalité de nos modifications :

- `textes.mjs` : remplace cinq textes français et trois textes anglais, affichés au moment de signer et sur la page `/articles/signature-disclosure` ;
- `textes.mjs` : le lien d'une demande annulée affiche « document annulé ». La version d'origine montrait encore le formulaire, alors que la signature y est refusée par le serveur ;
- `Dockerfile` : applique ce script à l'image officielle, sans autre changement.

Les autres fonctions, les mentions de Documenso et sa licence sont inchangées. Le dossier `packages/ee` (licence commerciale) n'est ni activé ni modifié.
Code source d'origine de la version utilisée : https://github.com/documenso/documenso/tree/v2.23.1

    BASE=documenso/documenso:v2.23.1@sha256:0a3221a7075fd88f029bfb132c1bf863f70cc8b2c2302535b983b6b47eca52c2
    docker build --build-arg BASE=$BASE -t cdv/documenso:v2.23.1-cdv1 deploy/documenso

Le script s'arrête si un texte attendu a changé dans une nouvelle version de Documenso : relire alors les textes avant de les remplacer.
Ces fichiers sont diffusés sous licence AGPL-3.0.
