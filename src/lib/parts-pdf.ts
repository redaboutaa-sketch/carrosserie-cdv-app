import type { CompanyInfo } from "./quotes";
import { eur as formatEur, orderTotals, type PurchaseOrder, type PurchaseOrderLine, type Supplier } from "./parts";

const money = (value: number) => formatEur(value).replace(/\u202f|\u00a0/g, " ");

export async function createPurchaseOrderDocument(order: PurchaseOrder, lines: PurchaseOrderLine[], supplier: Supplier, company: CompanyInfo) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  let y = 20;
  const wrap = (value: string, width: number) => pdf.splitTextToSize(value || " ", width) as string[];
  const date = (value: string | null) => value ? new Date(value).toLocaleDateString("fr-FR") : "À confirmer";

  pdf.setFont("helvetica", "bold").setFontSize(16).text(company.company_name, 15, y);
  pdf.setFontSize(14).text(`BON DE COMMANDE ${order.number}`, 195, y, { align: "right" });
  y += 8;
  pdf.setFont("helvetica", "normal").setFontSize(9);
  const companyLines = [company.address, company.siret ? `SIRET ${company.siret}` : ""].filter(Boolean);
  pdf.text(companyLines, 15, y);
  pdf.text(`Créée le ${date(order.created_at)}`, 195, y, { align: "right" });
  pdf.text(`Commandée le ${date(order.ordered_at)}`, 195, y + 5, { align: "right" });
  pdf.text(`Livraison prévue le ${date(order.expected_date)}`, 195, y + 10, { align: "right" });
  y += 24;

  pdf.setFont("helvetica", "bold").setFontSize(11).text("Fournisseur", 15, y);
  pdf.setFont("helvetica", "normal").setFontSize(9);
  y += 6;
  for (const line of [supplier.name, supplier.address, supplier.contact_name, supplier.phone, supplier.email].filter(Boolean)) {
    const rows = wrap(line, 100);
    pdf.text(rows, 15, y);
    y += rows.length * 4.2;
  }
  y += 8;

  const tableHead = () => {
    pdf.setFillColor(20, 20, 20).rect(15, y - 5, 180, 8, "F");
    pdf.setTextColor(255).setFont("helvetica", "bold").setFontSize(8);
    pdf.text("Référence et désignation", 17, y);
    pdf.text("Qté", 124, y, { align: "right" });
    pdf.text("PU HT", 151, y, { align: "right" });
    pdf.text("Remise", 170, y, { align: "right" });
    pdf.text("Total HT", 193, y, { align: "right" });
    pdf.setTextColor(0).setFont("helvetica", "normal");
    y += 9;
  };
  tableHead();
  for (const line of lines) {
    const rows = wrap(`${line.reference ? `${line.reference} · ` : ""}${line.description}`, 100);
    const height = rows.length * 4.2 + 3;
    if (y + height > 265) {
      pdf.addPage();
      y = 22;
      tableHead();
    }
    pdf.text(rows, 17, y);
    pdf.text(String(line.quantity).replace(".", ","), 124, y, { align: "right" });
    pdf.text(money(line.unit_price), 151, y, { align: "right" });
    pdf.text(`${String(line.discount_rate).replace(".", ",")} %`, 170, y, { align: "right" });
    pdf.text(money(line.quantity * line.unit_price * (1 - line.discount_rate / 100)), 193, y, { align: "right" });
    y += height;
    pdf.setDrawColor(225).line(15, y - 3, 195, y - 3);
  }
  if (y + 32 > 265) {
    pdf.addPage();
    y = 25;
  }
  y += 5;
  const totals = orderTotals(lines, order.delivery_fee);
  pdf.setFont("helvetica", "normal").text("Frais de livraison HT", 130, y);
  pdf.text(money(order.delivery_fee), 193, y, { align: "right" });
  y += 7;
  pdf.setFont("helvetica", "bold").setFontSize(11).text("Total achat HT", 130, y);
  pdf.text(money(totals.purchase), 193, y, { align: "right" });
  y += 14;
  pdf.setFont("helvetica", "normal").setFontSize(8).setTextColor(80);
  const notes = wrap(`Conditions tarifaires : ${supplier.pricing_terms || "non renseignées"}\nConditions de paiement : ${supplier.payment_terms || "non renseignées"}\nNotes : ${order.notes || "aucune"}`, 180);
  pdf.text(notes, 15, y);
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.text(`${order.number} · page ${page} / ${pages}`, 195, 289, { align: "right" });
  }
  return pdf;
}

export async function downloadPurchaseOrder(order: PurchaseOrder, lines: PurchaseOrderLine[], supplier: Supplier, company: CompanyInfo) {
  const pdf = await createPurchaseOrderDocument(order, lines, supplier, company);
  pdf.save(`${order.number}.pdf`);
}
