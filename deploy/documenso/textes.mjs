// Remplace, dans les traductions compilées de Documenso, les textes qui présentaient la signature comme équivalente
// à une signature manuscrite. Échoue si un texte attendu a changé : à relire à chaque nouvelle version de Documenso.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE = "https://github.com/redaboutaa-sketch/carrosserie-cdv-app/tree/main/deploy/documenso";
const texts = {
  fr: {
    marker: "a la même validité légale qu'une signature manuscrite",
    // Affiché au moment de signer.
    g0r4eq: "En signant ce document électroniquement, vous confirmez avoir pris connaissance du devis et accepter les prestations, les montants et les conditions qui y figurent. Votre consentement et les éléments de traçabilité associés à cette signature sont enregistrés.",
    "Bh+/Zs": "En savoir plus sur la <0>signature électronique</0>.",
    // Page « En savoir plus ».
    bF7aUY: "En signant un document sur cette plateforme, vous acceptez de le faire par voie électronique et de recevoir les messages nécessaires à cette signature. Vous pouvez aussi demander à signer un exemplaire papier.",
    UawrfY: "La signature proposée ici est une signature électronique simple. Ce n'est ni une signature avancée ni une signature qualifiée au sens du règlement européen eIDAS. Un code envoyé à votre adresse e-mail vérifie que vous avez accès à cette boîte ; il ne vérifie pas votre identité civile. La valeur de preuve de la signature s'apprécie selon les articles 1366 et 1367 du Code civil, au regard des éléments de traçabilité enregistrés.",
    DDlg06: `En utilisant ce service, vous affirmez avoir lu et compris ces informations. Cette plateforme utilise Documenso, logiciel libre sous licence AGPL-3.0, dont certains textes ont été modifiés. Code source et modifications : ${SOURCE}`,
  },
  en: {
    marker: "holds the same legal validity as a handwritten signature",
    g0r4eq: "By signing this document electronically, you confirm that you have read the quote and accept the services, amounts and terms it contains. Your consent and the traceability records associated with this signature are kept.",
    UawrfY: "The signature offered here is a simple electronic signature. It is neither an advanced nor a qualified signature under the European eIDAS regulation. A code sent to your email address checks that you have access to that mailbox; it does not verify your civil identity. The evidential value of the signature is assessed under articles 1366 and 1367 of the French Civil Code, in light of the traceability records kept.",
    DDlg06: `By using this service, you confirm that you have read and understood this information. This platform runs Documenso, free software under the AGPL-3.0 licence, with some texts modified. Source code and changes: ${SOURCE}`,
  },
};

const root = process.argv[2];
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const files = ["client/assets", "server/assets", "server/hono/packages/lib/translations/fr", "server/hono/packages/lib/translations/en"]
  .flatMap((d) => walk(join(root, d)))
  .filter((f) => /\/web[^/]*\.m?js$/.test(f));
const done = { fr: 0, en: 0 };
for (const file of files) {
  let code = readFileSync(file, "utf8");
  const lang = Object.keys(texts).find((l) => code.includes(texts[l].marker));
  if (!lang) continue;
  for (const [id, text] of Object.entries(texts[lang])) {
    if (id === "marker") continue;
    if (/["`\\$]/.test(text)) throw new Error(`Caractère interdit dans ${id}`);
    // Selon le fichier, les guillemets du JSON compilé sont protégés par une barre oblique inverse.
    const q = code.includes(`\\"${id}\\":[`) ? '\\"' : '"';
    const open = `${q}${id}${q}:[${q}`, start = code.indexOf(open), end = code.indexOf(`${q}]`, start);
    if (start < 0 || end < 0 || end - start > 2000 || code.indexOf(open, start + 1) >= 0) throw new Error(`Texte ${id} introuvable dans ${file}`);
    code = code.slice(0, start) + open + text + code.slice(end);
  }
  if (code.includes(texts[lang].marker)) throw new Error(`Ancien texte encore présent dans ${file}`);
  writeFileSync(file, code);
  done[lang]++;
}
if (done.fr < 3 || done.en < 3) throw new Error(`Fichiers modifiés : ${JSON.stringify(done)}`);
// Page du lien : une demande annulée affiche « document annulé », comme un document supprimé ou refusé.
// Documenso refuse déjà sa signature, mais laissait le client remplir le formulaire avant de le lui dire.
const pages = { client: 0, server: 0 };
for (const [side, dir] of [["client", "client/assets"], ["server", "server/assets"]])
  for (const file of walk(join(root, dir)).filter((f) => /\.m?js$/.test(f))) {
    const code = readFileSync(file, "utf8");
    const next = code.replace(/([\w$]+)\.deletedAt\s*\|\|\s*\1\.status\s*===\s*([\w$.]*DocumentStatus(?:\$\d+)?)\.REJECTED(?=\s*[?)])/g, (found, v, status) => (pages[side]++, `${found} || ${v}.status === ${status}.CANCELLED`));
    if (next !== code) writeFileSync(file, next);
  }
if (pages.client !== 2 || pages.server !== 2) throw new Error(`Pages modifiées : ${JSON.stringify(pages)}`);
console.log("Textes remplacés :", JSON.stringify(done), "· pages d’annulation :", JSON.stringify(pages));
