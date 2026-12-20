import {
  company as defaultCompany,
  invoiceMentions,
  lineTotal,
  lineVatRate,
  quoteMentions,
  rateLabel,
  totals,
  type CompanyInfo,
  type QuoteLine,
} from "./quotes";

const eur = (n: number) =>
  n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" }).replace(/\u202f|\u00a0/g, " ");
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
  draft?: boolean | undefined;
};

const BOTTOM = 276; // dernière ligne utilisable avant le pied de page
const ROW = 4.2; // hauteur d’une ligne de texte en corps 9

export async function createDocument(doc: DocumentData, issuer: CompanyInfo = defaultCompany) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const wrap = (text: string, width: number) => pdf.splitTextToSize(text || " ", width) as string[];
  /** Écrit un bloc en revenant à la ligne et renvoie la position de la ligne suivante. */
  const block = (text: string, x: number, y: number, width: number) => {
    const rows = wrap(text, width);
    pdf.text(rows, x, y);
    return y + rows.length * ROW;
  };

  pdf.setFont("helvetica", "bold").setFontSize(16);
  let left = block(issuer.company_name || "Société à compléter", 15, 20, 95) + 1.5;
  pdf.setFont("helvetica", "normal").setFontSize(9);
  for (const line of [
    issuer.address || "Adresse à compléter",
    `${issuer.legal_form || "Forme juridique à compléter"} · Capital : ${issuer.capital || "à compléter"}`,
    `SIRET : ${issuer.siret || "à compléter"}`,
    `N° TVA intracommunautaire : ${issuer.vat_number || "à compléter"}`,
  ])
    left = block(line, 15, left, 95);

  pdf.setFont("helvetica", "bold").setFontSize(14).text(`${doc.type} ${doc.number}`, 195, 20, { align: "right" });
  pdf.setFont("helvetica", "normal").setFontSize(9);
  let right = 26;
  pdf.text(`Date : ${date(doc.date)}`, 195, right, { align: "right" });
  if (doc.quoteNumber) pdf.text(`Devis d’origine : ${doc.quoteNumber}`, 195, (right += 5), { align: "right" });
  if (doc.draft) {
    pdf.setTextColor(180, 45, 45).setFont("helvetica", "bold").setFontSize(11);
    pdf.text("BROUILLON", 195, (right += 7), { align: "right" });
    pdf.setTextColor(0).setFont("helvetica", "normal").setFontSize(9);
  }

  const top = Math.max(left, right + ROW, 44) + 8;
  pdf.setFont("helvetica", "bold").text("Véhicule", 15, top);
  pdf.text("Client", 120, top);
  pdf.setFont("helvetica", "normal");
  const vehicleEnd = block(doc.vehicle, 15, top + 5, 95);
  let clientEnd = top + 5;
  for (const line of [doc.customer_name, doc.customer_address, doc.customer_email].filter(Boolean))
    clientEnd = block(line, 120, clientEnd, 75);

  let y = Math.max(vehicleEnd, clientEnd) + 8;
  const tableHead = () => {
    pdf.setFillColor(20, 20, 20).rect(15, y - 5, 180, 7, "F");
    pdf.setTextColor(255).setFont("helvetica", "bold").setFontSize(9);
    pdf.text("Désignation", 17, y);
    pdf.text("Qté", 122, y, { align: "right" });
    pdf.text("PU HT", 148, y, { align: "right" });
    pdf.text("TVA", 166, y, { align: "right" });
    pdf.text("Total HT", 193, y, { align: "right" });
    pdf.setTextColor(0).setFont("helvetica", "normal");
    y += 7;
  };
  const newPage = () => {
    pdf.addPage();
    y = 22;
  };
  tableHead();
  for (const line of doc.lines) {
    const rows = wrap(line.label, 92);
    const height = rows.length * ROW + 2.6;
    if (y + height > BOTTOM) {
      newPage();
      tableHead();
    }
    pdf.text(rows, 17, y);
    pdf.text(String(line.qty).replace(".", ","), 122, y, { align: "right" });
    pdf.text(eur(line.unit_price), 148, y, { align: "right" });
    pdf.text(rateLabel(lineVatRate(line, doc.vat_rate)), 166, y, { align: "right" });
    pdf.text(eur(lineTotal(line)), 193, y, { align: "right" });
    y += height;
    pdf.setDrawColor(225).line(15, y - 3.4, 195, y - 3.4);
  }

  const t = totals(doc.lines, doc.vat_rate);
  const accepted = doc.type === "Devis" && doc.accepted;
  const vatRows = (t.rates.length ? t.rates : [{ rate: doc.vat_rate, ht: 0, vat: 0 }]).map((r) => [
    t.rates.length > 1 ? `TVA ${rateLabel(r.rate)} sur ${eur(r.ht)}` : `TVA ${rateLabel(r.rate)}`,
    eur(r.vat),
  ]);
  if (y + 18 + vatRows.length * 6 + (accepted ? 10 : 0) > BOTTOM) newPage();
  y += 4;
  pdf.setDrawColor(0).line(120, y - 5, 195, y - 5);
  [
    ["Total HT", eur(t.ht)],
    ...vatRows,
    ["Total TTC", eur(t.ttc)],
  ].forEach(([a, b], i, all) => {
    pdf.setFont("helvetica", i === all.length - 1 ? "bold" : "normal");
    pdf.text(a!, 125, y);
    pdf.text(b!, 193, y, { align: "right" });
    y += 6;
  });
  if (accepted) {
    y += 4;
    pdf.setFont("helvetica", "bold").text(`Bon pour accord — devis accepté le ${date(doc.accepted!)}`, 15, y);
    y += 4;
  }

  pdf.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(80);
  const mentions = [
    ...(doc.type === "Devis" ? quoteMentions : invoiceMentions),
    `Assurance responsabilité civile professionnelle : ${issuer.insurance || "à compléter"}`,
  ].map((m) => wrap(m, 180));
  const mentionsHeight = mentions.reduce((s, rows) => s + rows.length * 3.6, 0);
  if (y + 8 + mentionsHeight > BOTTOM + 4) newPage();
  y = Math.max(y + 8, BOTTOM + 4 - mentionsHeight);
  for (const rows of mentions) {
    pdf.text(rows, 15, y);
    y += rows.length * 3.6;
  }

  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.text(`${doc.type} ${doc.number} · page ${i} / ${pages}`, 195, 289, { align: "right" });
  }
  return pdf;
}

export async function downloadDocument(doc: DocumentData, issuer: CompanyInfo = defaultCompany) {
  const pdf = await createDocument(doc, issuer);
  pdf.save(`${doc.type}-${doc.number}.pdf`);
}
