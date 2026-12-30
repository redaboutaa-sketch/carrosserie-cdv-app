import {
  company as defaultCompany,
  documentModel,
  documentModelLabels,
  documentSections,
  hasInsurance,
  insuranceSplit,
  invoiceMentions,
  lineTotal,
  lineVatRate,
  quoteMentions,
  rateLabel,
  totals,
  type CompanyInfo,
  type QuoteInsurance,
  type QuoteLine,
} from "./quotes";
import logoAsset from "@/assets/logo-carrosserie-vendeville.png.asset.json";

/** Remplace les espaces fines/insécables et caractères hors WinAnsi pour un rendu propre en police standard PDF. */
export const cleanText = (s: string) =>
  s
    .replace(/\u202f|\u00a0/g, " ")
    .replace(/\u2019|\u2018/g, "'")
    .replace(/\u2013|\u2014/g, "-")
    .replace(/\u2212/g, "-");
const clean = cleanText;
const num = (n: number) =>
  clean(n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const eur = (n: number) => `${num(n)} €`;
const date = (s: string) => new Date(s).toLocaleDateString("fr-FR");

export type DocumentData = {
  type: "Devis" | "Facture";
  number: string;
  date: string;
  customer_name: string;
  customer_address: string;
  customer_email: string;
  vehicle: string;
  lines: QuoteLine[];
  vat_rate: number;
  accepted?: string | null;
  quoteNumber?: string | undefined;
  quoteDate?: string | undefined;
  serviceDate?: string | undefined;
  draft?: boolean | undefined;
  insurance?: Partial<QuoteInsurance> | undefined;
  /** Modèle mécanique, carrosserie ou pare-brise ; vide : choisi d’après les lignes. */
  template?: string | undefined;
  /** Kilométrage relevé, imprimé sur la facture ; absent s’il n’est pas connu. */
  mileage?: number | null | undefined;
  /** Devis à signer en ligne : réserve l’emplacement de la signature et de la date, et en donne la position. */
  onSignatureSlot?: ((slot: SignatureSlot) => void) | undefined;
};

/** Zone en pourcentage de la page, origine en haut à gauche. */
type Box = { positionX: number; positionY: number; width: number; height: number };
export type SignatureSlot = { page: number; signature: Box; date: Box };

const M = 12.4; // marge gauche (35 pt)
const R = 197.6; // bord droit (560 pt)
const W = R - M; // largeur utile (185.2 mm)
const CONTENT_BOTTOM = 270; // limite basse avant le pied de page
const FOOTER_Y = 275;

const NAVY = [7, 19, 38] as const;
const BLUE = [0, 120, 190] as const;
const SKY = [81, 187, 246] as const;
const ICE = [158, 223, 255] as const;
const CARD = [239, 246, 250] as const;
const ALT = [244, 248, 250] as const;
const BORDER = [220, 229, 236] as const;
const INK = [23, 43, 59] as const;
const MUTED = [82, 100, 117] as const;

let cachedLogo: Promise<Uint8Array | null> | null = null;

export function loadLogoBytes(): Promise<Uint8Array | null> {
  if (cachedLogo) return cachedLogo;
  const load = (async () => {
    try {
      const url =
        typeof window !== "undefined"
          ? logoAsset.url
          : `https://app.carrosserie-cdv.fr${logoAsset.url}`;
      const res = await fetch(url);
      if (!res.ok) return null;
      return new Uint8Array(await res.arrayBuffer());
    } catch {
      return null;
    }
  })();
  cachedLogo = load;
  // Un échec passager ne prive pas de logo les documents suivants.
  void load.then((logo) => logo ?? (cachedLogo = null));
  return load;
}

function splitAddress(address: string): string[] {
  return address
    .split(/\n|,\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export async function createDocument(doc: DocumentData, issuer: CompanyInfo = defaultCompany) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const logoBytes = await loadLogoBytes();
  const wrap = (text: string, width: number) => pdf.splitTextToSize(clean(text || " "), width) as string[];

  // 1. Bandeau supérieur bleu nuit + filet bleu accent
  pdf.setFillColor(...NAVY).rect(0, 0, 210, 56.8, "F");
  pdf.setFillColor(...BLUE).rect(0, 56.8, 210, 1.4, "F");

  if (logoBytes) {
    pdf.addImage(logoBytes, "PNG", 8.5, 5.4, 92, 46, undefined, "MEDIUM");
  } else {
    pdf.setTextColor(255).setFont("helvetica", "bold").setFontSize(16);
    pdf.text(clean((issuer.company_name || "Carrosserie de Vendeville").toUpperCase()), M, 30);
  }

  const model = documentModel(doc.lines, doc.template);
  pdf.setTextColor(...ICE).setFont("helvetica", "bold").setFontSize(8.5);
  pdf.text(clean(documentModelLabels[model].toUpperCase()), R, 10.5, { align: "right", charSpace: 0.6 });
  pdf.setTextColor(255).setFont("helvetica", "bold").setFontSize(28);
  pdf.text(doc.type.toUpperCase(), R, 22, { align: "right" });
  pdf.setTextColor(...SKY).setFont("helvetica", "bold").setFontSize(18.5);
  pdf.text(clean(`N° ${doc.number}`), R, 33.2, { align: "right" });
  pdf.setTextColor(255).setFont("helvetica", "normal").setFontSize(10);
  pdf.text(clean(`Date d'émission : ${date(doc.date)}`), R, 44.5, { align: "right" });
  if (doc.draft) {
    pdf.setTextColor(255, 200, 110).setFont("helvetica", "bold").setFontSize(10);
    pdf.text("BROUILLON", R, 51.8, { align: "right" });
  }

  // 2. Bloc Émetteur (gauche) & Client / Facturé à (carte droite)
  const partyTop = 62.5;
  const issuerLines = [
    ...splitAddress(issuer.address || "Adresse à compléter"),
    issuer.siret ? `SIRET : ${issuer.siret}` : "SIRET : à compléter",
    ...[
      issuer.legal_form || issuer.capital
        ? [issuer.legal_form, issuer.capital ? `Capital : ${issuer.capital}` : ""].filter(Boolean).join(" · ")
        : "",
      issuer.vat_number ? `N° TVA : ${issuer.vat_number}` : "",
    ].filter(Boolean),
  ];

  pdf.setTextColor(...BLUE).setFont("helvetica", "bold").setFontSize(8.8);
  pdf.text("ÉMETTEUR", M, partyTop + 3);
  pdf.setTextColor(...INK).setFont("helvetica", "bold").setFontSize(11.8);
  const issuerNameRows = wrap((issuer.company_name || "Société à compléter").toUpperCase(), 90);
  pdf.text(issuerNameRows, M, partyTop + 9.5);
  let leftY = partyTop + 9.5 + issuerNameRows.length * 4.8 + 0.5;
  pdf.setFont("helvetica", "normal").setFontSize(9.5);
  for (const line of issuerLines) {
    const rows = wrap(line, 90);
    pdf.text(rows, M, leftY);
    leftY += rows.length * 4.3;
  }

  const clientX = 109.4;
  const clientW = R - clientX;
  const clientPad = 5.2;
  const clientInnerW = clientW - clientPad * 2;
  pdf.setFont("helvetica", "bold").setFontSize(11.8);
  const clientNameRows = wrap((doc.customer_name || "Client").toUpperCase(), clientInnerW);
  pdf.setFont("helvetica", "normal").setFontSize(9.5);
  const clientDetailRows = [
    ...splitAddress(doc.customer_address),
    ...(doc.customer_email ? [doc.customer_email] : []),
  ].flatMap((l) => wrap(l, clientInnerW));
  const clientCardH = Math.max(32, 12.5 + clientNameRows.length * 4.8 + clientDetailRows.length * 4.3 + 4);

  pdf.setFillColor(...CARD).roundedRect(clientX, partyTop - 1, clientW, clientCardH, 3, 3, "F");
  pdf.setTextColor(...BLUE).setFont("helvetica", "bold").setFontSize(8.8);
  pdf.text(doc.type === "Facture" ? "FACTURÉ À" : "CLIENT", clientX + clientPad, partyTop + 4.8);
  pdf.setTextColor(...INK).setFont("helvetica", "bold").setFontSize(11.8);
  pdf.text(clientNameRows, clientX + clientPad, partyTop + 11.2);
  let rightY = partyTop + 11.2 + clientNameRows.length * 4.8 + 0.5;
  pdf.setFont("helvetica", "normal").setFontSize(9.5);
  for (const row of clientDetailRows) {
    pdf.text(row, clientX + clientPad, rightY);
    rightY += 4.3;
  }

  // 3. Bandeau Véhicule & Référence
  const vehTop = Math.max(leftY, partyTop - 1 + clientCardH) + 4;
  pdf.setFont("helvetica", "bold").setFontSize(11.5);
  const vehRows = wrap((doc.vehicle || "Véhicule non renseigné").replace(/\s*·\s*/g, " • ").toUpperCase(), 108);
  const mileage = doc.type === "Facture" && doc.mileage ? `Kilométrage : ${doc.mileage.toLocaleString("fr-FR")} km` : "";
  const vehH = Math.max(19, 11.5 + vehRows.length * 4.8 + (mileage ? 5.2 : 0) + 3);
  pdf.setFillColor(...CARD).roundedRect(M, vehTop, W, vehH, 3, 3, "F");
  pdf.setTextColor(...BLUE).setFont("helvetica", "bold").setFontSize(8);
  pdf.text("VÉHICULE", M + 4.8, vehTop + 5.5);
  pdf.setTextColor(...INK).setFont("helvetica", "bold").setFontSize(11.5);
  pdf.text(vehRows, M + 4.8, vehTop + 12.2);
  if (mileage) pdf.setFont("helvetica", "normal").setFontSize(9).text(clean(mileage), M + 4.8, vehTop + 12.2 + vehRows.length * 4.8);

  pdf.setFont("helvetica", "normal").setFontSize(9);
  if (doc.type === "Facture") {
    pdf.setTextColor(...INK);
    pdf.text(clean(`Date de prestation : ${date(doc.serviceDate ?? doc.date)}`), R - 4.8, vehTop + 6.4, {
      align: "right",
    });
    if (doc.quoteNumber) {
      pdf.setTextColor(...MUTED);
      const ref = doc.quoteDate
        ? `Devis n° ${doc.quoteNumber} du ${date(doc.quoteDate)}`
        : `Devis n° ${doc.quoteNumber}`;
      pdf.text(clean(ref), R - 4.8, vehTop + 12.8, { align: "right" });
    }
  } else {
    pdf.setTextColor(...INK);
    pdf.text("Validité : 30 jours", R - 4.8, vehTop + 6.4, { align: "right" });
    if (doc.accepted) {
      pdf.setTextColor(...BLUE);
      pdf.text(clean(`Accepté le ${date(doc.accepted)}`), R - 4.8, vehTop + 12.8, { align: "right" });
    }
  }

  // 4. Tableau des prestations
  let y = vehTop + vehH + 5;
  const colQty = 117;
  const colPu = 144.5;
  const colTotal = 172.5;
  const colVat = R - 4.5;

  const tableHead = () => {
    pdf.setFillColor(...NAVY).roundedRect(M, y, W, 9.8, 2.5, 2.5, "F");
    pdf.setTextColor(255).setFont("helvetica", "bold").setFontSize(8.8);
    const textY = y + 6.2;
    pdf.text("DÉSIGNATION", M + 4.5, textY);
    pdf.text("QTÉ", colQty, textY, { align: "right" });
    pdf.text("PU HT (€)", colPu, textY, { align: "right" });
    pdf.text("TOTAL HT (€)", colTotal, textY, { align: "right" });
    pdf.text("TVA", colVat, textY, { align: "right" });
    pdf.setTextColor(...INK).setFont("helvetica", "normal").setFontSize(9.5);
    y += 9.8;
  };
  const newPage = () => {
    pdf.addPage();
    y = 18;
  };

  tableHead();
  // Rubriques propres au modèle ; sans intérêt quand toutes les lignes sont dans la même.
  const sections = documentSections(doc.lines, model);
  let idx = 0;
  for (const section of sections) {
    if (sections.length > 1) {
      if (y + 5.6 + 8.4 > CONTENT_BOTTOM) {
        newPage();
        tableHead();
      }
      pdf.setFillColor(...CARD).rect(M, y, W, 5.6, "F");
      pdf.setTextColor(...BLUE).setFont("helvetica", "bold").setFontSize(8);
      pdf.text(clean(section.title.toUpperCase()), M + 4.5, y + 3.9);
      pdf.setTextColor(...MUTED);
      pdf.text(num(section.ht), colTotal, y + 3.9, { align: "right" });
      y += 5.6;
    }
    for (const line of section.lines) {
      pdf.setFont("helvetica", "normal").setFontSize(9.5);
      const rows = wrap(line.label, 86);
      const rowH = Math.max(8.4, rows.length * 4.2 + 4.2);
      if (y + rowH > CONTENT_BOTTOM) {
        newPage();
        tableHead();
      }
      if (idx % 2 === 0) {
        pdf.setFillColor(...ALT).rect(M, y, W, rowH, "F");
      }
      const baseline = y + 5.5;
      pdf.setTextColor(...INK);
      pdf.text(rows, M + 4.5, baseline);
      pdf.text(num(line.qty), colQty, baseline, { align: "right" });
      pdf.text(num(line.unit_price), colPu, baseline, { align: "right" });
      pdf.text(num(lineTotal(line)), colTotal, baseline, { align: "right" });
      pdf.text(clean(rateLabel(lineVatRate(line, doc.vat_rate))), colVat, baseline, { align: "right" });
      y += rowH;
      idx += 1;
      pdf.setDrawColor(...BORDER).setLineWidth(0.23).line(M, y, R, y);
    }
  }

  // 5. Bloc inférieur : Règlement / Accord à gauche, Totaux + encadré bleu nuit à droite
  const t = totals(doc.lines, doc.vat_rate);
  const vatRows: [string, string][] = (t.rates.length ? t.rates : [{ rate: doc.vat_rate, ht: 0, vat: 0 }]).map((r) => [
    t.rates.length > 1
      ? `TVA (${rateLabel(r.rate)}) sur ${eur(r.ht)}`
      : `TVA (${rateLabel(r.rate)})`,
    eur(r.vat),
  ]);
  const summaryRows: [string, string, boolean][] = [
    ["Total HT", eur(t.ht), false],
    ...vatRows.map(([label, val]): [string, string, boolean] => [label, val, false]),
    ["Total TTC", eur(t.ttc), true],
  ];
  // Assurance : la prise en charge est déduite du reste à payer, le total du document ne change pas.
  const split = insuranceSplit(t.ttc, doc.insurance);
  const insured = hasInsurance(split.insurance);
  if (split.covered > 0) summaryRows.push(["Prise en charge assurance", `- ${eur(split.covered)}`, false]);
  const insuranceNotes = insured
    ? [
        split.insurance.name.trim() && `Assurance : ${split.insurance.name.trim()}`,
        split.insurance.claim_number.trim() && `Sinistre n° ${split.insurance.claim_number.trim()}`,
        split.insurance.deductible > 0 && `Franchise : ${eur(split.insurance.deductible)}`,
      ].filter((x): x is string => !!x)
    : [];
  const rowStep = 8.2;
  const boxH = 17.5;
  const totalsH = summaryRows.length * rowStep + boxH + 1;
  // Assurance, sinistre et franchise sur une ligne compacte, pour garder le document sur une page.
  const leftCardW = 87;
  pdf.setFont("helvetica", "normal").setFontSize(8.5);
  const insuranceRows = insuranceNotes.length ? wrap(insuranceNotes.join(" · "), leftCardW - 10.4) : [];
  const signable = doc.type === "Devis" && !doc.accepted && !!doc.onSignatureSlot;
  const cardBase = signable ? 38 : 33;
  const leftCardH = cardBase + (insuranceRows.length ? insuranceRows.length * 4.2 + 1.5 : 0);
  const summaryH = Math.max(totalsH, leftCardH);
  if (y + 5 + summaryH > CONTENT_BOTTOM) newPage();
  const sumTop = y + 5;

  // Carte gauche (Règlement pour facture, Accord client pour devis)
  pdf.setFillColor(...CARD).roundedRect(M, sumTop, leftCardW, leftCardH, 3, 3, "F");
  if (doc.type === "Facture") {
    pdf.setTextColor(...BLUE).setFont("helvetica", "bold").setFontSize(9.5);
    pdf.text("RÈGLEMENT", M + 5.2, sumTop + 7.5);
    pdf.setTextColor(...INK).setFont("helvetica", "bold").setFontSize(9.5);
    pdf.text("Mode : virement bancaire", M + 5.2, sumTop + 15);
    pdf.setFont("helvetica", "normal").setFontSize(9.5);
    pdf.text("Échéance : à réception", M + 5.2, sumTop + 21.8);
    pdf.setTextColor(...MUTED).setFontSize(8.5);
    pdf.text(clean(`Référence du virement : facture ${doc.number}`), M + 5.2, sumTop + 28.5);
  } else {
    pdf.setTextColor(...BLUE).setFont("helvetica", "bold").setFontSize(9.5);
    pdf.text("ACCORD CLIENT", M + 5.2, sumTop + 7.5);
    if (doc.accepted) {
      pdf.setTextColor(...INK).setFont("helvetica", "bold").setFontSize(9.5);
      pdf.text("Bon pour accord", M + 5.2, sumTop + 15);
      pdf.setFont("helvetica", "normal").setFontSize(9.5);
      pdf.text(clean(`Devis accepté le ${date(doc.accepted)}`), M + 5.2, sumTop + 21.8);
    } else if (signable) {
      pdf.setTextColor(...INK).setFont("helvetica", "bold").setFontSize(8.5);
      pdf.text(clean(`Bon pour accord · ${eur(t.ttc)} TTC`), M + 5.2, sumTop + 12.8);
      const top = sumTop + 15.2;
      const slot = (x: number, width: number, label: string): Box => {
        pdf.setFillColor(255, 255, 255).setDrawColor(...BORDER).setLineWidth(0.23).roundedRect(x, top, width, 15, 1.5, 1.5, "FD");
        pdf.setTextColor(...MUTED).setFont("helvetica", "normal").setFontSize(7);
        pdf.text(label, x, top + 18.2);
        return { positionX: ((x + 1) / 210) * 100, positionY: ((top + 1) / 297) * 100, width: ((width - 2) / 210) * 100, height: (13 / 297) * 100 };
      };
      doc.onSignatureSlot?.({
        page: pdf.getNumberOfPages(),
        signature: slot(M + 5.2, 45, "Signature du client"),
        date: slot(M + 52.2, 29.6, "Date"),
      });
    } else {
      pdf.setTextColor(...INK).setFont("helvetica", "bold").setFontSize(9.5);
      pdf.text("Validité de l'offre : 30 jours", M + 5.2, sumTop + 15);
      pdf.setTextColor(...MUTED).setFont("helvetica", "normal").setFontSize(8.5);
      pdf.text("Date, mention « Bon pour accord »", M + 5.2, sumTop + 21.8);
      pdf.text("et signature du client :", M + 5.2, sumTop + 26.8);
    }
  }

  if (insuranceNotes.length) {
    pdf.setTextColor(...INK).setFont("helvetica", "normal").setFontSize(8.5);
    pdf.text(insuranceRows, M + 5.2, sumTop + cardBase + 0.5);
  }

  // Colonne droite : Total HT, TVA, Total TTC + encadré NET À PAYER / MONTANT DU DEVIS
  const totX = 106.8;
  let totY = sumTop + 5;
  summaryRows.forEach(([label, value, isTotal], i) => {
    if (isTotal) {
      pdf.setTextColor(...INK).setFont("helvetica", "bold").setFontSize(10.5);
    } else {
      pdf.setTextColor(...MUTED).setFont("helvetica", "normal").setFontSize(9.8);
    }
    pdf.text(clean(label), totX, totY);
    pdf.setTextColor(...INK).setFont("helvetica", "bold").setFontSize(11);
    pdf.text(clean(value), R, totY, { align: "right" });
    if (i < summaryRows.length - 1) {
      pdf.setDrawColor(...BORDER).setLineWidth(0.23).line(totX, totY + 2.6, R, totY + 2.6);
    }
    totY += rowStep;
  });

  const boxX = 105.8;
  const boxW = R - boxX;
  const boxY = totY - 2.6;
  pdf.setFillColor(...NAVY).roundedRect(boxX, boxY, boxW, boxH, 3, 3, "F");
  pdf.setTextColor(...ICE).setFont("helvetica", "bold").setFontSize(8.5);
  pdf.text(
    split.covered > 0 ? "RESTE À PAYER PAR LE CLIENT" : doc.type === "Facture" ? "NET À PAYER" : "MONTANT DU DEVIS",
    boxX + 5.2,
    boxY + 6.1,
  );
  pdf.setTextColor(255).setFont("helvetica", "bold").setFontSize(20.5);
  pdf.text(clean(eur(split.covered > 0 ? split.customer : t.ttc)), R - 5.2, boxY + 13.4, { align: "right" });

  // 6. Mentions légales au-dessus du pied de page
  y = Math.max(sumTop + leftCardH, boxY + boxH) + 3.5;
  pdf.setFont("helvetica", "normal").setFontSize(6.6).setTextColor(...MUTED);
  const mentions = [
    ...(doc.type === "Devis" ? quoteMentions : invoiceMentions),
    ...(issuer.insurance ? [`Assurance RC professionnelle : ${issuer.insurance}`] : []),
  ].map((m) => wrap(m, W));
  const mentionsH = mentions.reduce((s, rows) => s + rows.length * 2.9, 0);
  if (y + mentionsH > FOOTER_Y - 2) newPage();
  y = Math.max(y, FOOTER_Y - 2 - mentionsH);
  for (const rows of mentions) {
    pdf.text(rows, M, y);
    y += rows.length * 2.9;
  }

  // 7. Pied de page sur chaque page
  const footerTitle = clean((issuer.company_name || "Carrosserie de Vendeville").toUpperCase());
  const footerDetails = clean(
    [
      splitAddress(issuer.address || "Adresse à compléter").join(" · "),
      issuer.siret ? `SIRET ${issuer.siret}` : "",
      issuer.legal_form ? `${issuer.legal_form}${issuer.capital ? ` · Capital ${issuer.capital}` : ""}` : "",
      issuer.vat_number ? `TVA ${issuer.vat_number}` : "",
    ]
      .filter(Boolean)
      .join(" · "),
  );
  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.setDrawColor(...BORDER).setLineWidth(0.23).line(M, FOOTER_Y, R, FOOTER_Y);
    pdf.setTextColor(...INK).setFont("helvetica", "bold").setFontSize(8.8);
    pdf.text(footerTitle, M, FOOTER_Y + 5.6);
    pdf.setTextColor(...MUTED).setFont("helvetica", "normal").setFontSize(7.8);
    const detailRow = wrap(footerDetails, W - 20)[0] ?? "";
    pdf.text(detailRow, M, FOOTER_Y + 10.6);
    pdf.text(`${i} / ${pages}`, R, FOOTER_Y + 10.6, { align: "right" });
  }
  return pdf;
}

export async function downloadDocument(doc: DocumentData, issuer: CompanyInfo = defaultCompany) {
  const pdf = await createDocument(doc, issuer);
  pdf.save(`${doc.type}-${doc.number}.pdf`);
}

/** Fichier PDF en mémoire, pour l’aperçu et l’impression avant téléchargement. */
export async function documentBlob(doc: DocumentData, issuer: CompanyInfo = defaultCompany) {
  const pdf = await createDocument(doc, issuer);
  return { blob: pdf.output("blob") as Blob, name: `${doc.type}-${doc.number}.pdf` };
}
