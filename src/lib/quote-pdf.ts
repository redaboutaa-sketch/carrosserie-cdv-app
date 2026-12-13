import {
  company as defaultCompany,
  invoiceMentions,
  quoteMentions,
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

export async function createDocument(doc: DocumentData, issuer: CompanyInfo = defaultCompany) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  let y = 20;
  pdf.setFont("helvetica", "bold").setFontSize(16).text(issuer.company_name || "Société à compléter", 15, y);
  pdf.setFont("helvetica", "normal").setFontSize(9);
  [
    issuer.address || "Adresse à compléter",
    `${issuer.legal_form || "Forme juridique à compléter"} · Capital : ${issuer.capital || "à compléter"}`,
    `SIRET : ${issuer.siret || "à compléter"}`,
    `N° TVA intracommunautaire : ${issuer.vat_number || "à compléter"}`,
  ].forEach((line) => {
    y += 5;
    pdf.text(pdf.splitTextToSize(line, 95), 15, y);
  });
  pdf
    .setFont("helvetica", "bold")
    .setFontSize(14)
    .text(`${doc.type} ${doc.number}`, 195, 20, { align: "right" });
  pdf
    .setFont("helvetica", "normal")
    .setFontSize(9)
    .text(`Date : ${date(doc.date)}`, 195, 26, { align: "right" });
  if (doc.quoteNumber)
    pdf.text(`Devis d’origine : ${doc.quoteNumber}`, 195, 31, { align: "right" });
  if (doc.draft) {
    pdf.setTextColor(180, 45, 45).setFont("helvetica", "bold").setFontSize(11);
    pdf.text("BROUILLON", 195, 39, { align: "right" });
    pdf.setTextColor(0);
  }
  y = 52;
  pdf.setFont("helvetica", "bold").text("Client", 120, y);
  pdf.setFont("helvetica", "normal");
  [doc.customer_name, doc.customer_address, doc.customer_email].filter(Boolean).forEach((line) => {
    y += 5;
    pdf.text(pdf.splitTextToSize(line, 75), 120, y);
  });
  pdf.setFont("helvetica", "bold").text("Véhicule", 15, 52);
  pdf.setFont("helvetica", "normal").text(pdf.splitTextToSize(doc.vehicle, 95), 15, 57);
  y = Math.max(y, 62) + 12;
  pdf.setFillColor(20, 20, 20).rect(15, y - 5, 180, 7, "F");
  pdf.setTextColor(255).setFont("helvetica", "bold");
  pdf.text("Désignation", 17, y);
  pdf.text("Qté", 130, y, { align: "right" });
  pdf.text("PU HT", 160, y, { align: "right" });
  pdf.text("Total HT", 193, y, { align: "right" });
  pdf.setTextColor(0).setFont("helvetica", "normal");
  for (const line of doc.lines) {
    y += 7;
    if (y > 260) {
      pdf.addPage();
      y = 20;
    }
    pdf.text(pdf.splitTextToSize(line.label, 105), 17, y);
    pdf.text(String(line.qty).replace(".", ","), 130, y, { align: "right" });
    pdf.text(eur(line.unit_price), 160, y, { align: "right" });
    pdf.text(eur(line.qty * line.unit_price), 193, y, { align: "right" });
  }
  const t = totals(doc.lines, doc.vat_rate);
  y += 10;
  pdf.line(120, y - 5, 195, y - 5);
  [
    ["Total HT", eur(t.ht)],
    [`TVA ${String(doc.vat_rate).replace(".", ",")} %`, eur(t.vat)],
    ["Total TTC", eur(t.ttc)],
  ].forEach(([a, b], i) => {
    pdf.setFont("helvetica", i === 2 ? "bold" : "normal");
    pdf.text(a!, 125, y);
    pdf.text(b!, 193, y, { align: "right" });
    y += 6;
  });
  if (doc.type === "Devis" && doc.accepted) {
    y += 4;
    pdf
      .setFont("helvetica", "bold")
      .text(`Bon pour accord — devis accepté le ${date(doc.accepted)}`, 15, y);
  }
  y = Math.max(y + 12, 235);
  pdf.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(80);
  for (const mention of [
    ...(doc.type === "Devis" ? quoteMentions : invoiceMentions),
    `Assurance responsabilité civile professionnelle : ${issuer.insurance || "à compléter"}`,
  ]) {
    const lines = pdf.splitTextToSize(mention, 180);
    pdf.text(lines, 15, y);
    y += lines.length * 3.6;
  }
  return pdf;
}

export async function downloadDocument(doc: DocumentData, issuer: CompanyInfo = defaultCompany) {
  const pdf = await createDocument(doc, issuer);
  pdf.save(`${doc.type}-${doc.number}.pdf`);
}
