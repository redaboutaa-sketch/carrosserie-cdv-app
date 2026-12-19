import type { ReportSheet, SheetCell } from "./profitability";

/** La police du PDF ne connaît ni le signe moins typographique ni les espaces insécables fines. */
const plain = (value: string) => value.replace(/\u202f|\u00a0/g, " ").replace(/\u2212/g, "-");
const text = (cell: SheetCell) =>
  plain(cell === null ? "-" : typeof cell === "number" ? cell.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) : cell);

/** Rapport PDF paysage : une section par tableau, en-têtes répétés à chaque page. */
export async function createProfitPdf(title: string, period: string, sheets: ReportSheet[], note: string) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const left = 12, width = 273, bottom = 192;
  let y = 16;
  pdf.setFont("helvetica", "bold").setFontSize(15).text(plain(title), left, y);
  pdf.setFont("helvetica", "normal").setFontSize(9).text(plain(period), left + width, y, { align: "right" });
  y += 6;
  pdf.setFontSize(8).setTextColor(90).text(pdf.splitTextToSize(plain(note), width) as string[], left, y);
  pdf.setTextColor(0);
  y += 10;
  for (const sheet of sheets) {
    const cols = Math.max(...sheet.rows.map((r) => r.length), 1);
    const summary = sheet.sheet === "Synthèse";
    const colWidth = summary ? 90 : width / cols;
    const head = summary ? null : sheet.rows[0];
    const body = summary ? sheet.rows.slice(1) : sheet.rows.slice(1);
    const drawHead = () => {
      pdf.setFont("helvetica", "bold").setFontSize(11).text(sheet.sheet, left, y);
      y += 6;
      if (!head) return;
      pdf.setFillColor(20, 20, 20).rect(left, y - 4, width, 9, "F");
      pdf.setTextColor(255).setFontSize(6.5);
      head.forEach((cell, n) => pdf.text(pdf.splitTextToSize(text(cell), colWidth - 2) as string[], left + 1 + n * colWidth, y));
      pdf.setTextColor(0);
      y += 9;
    };
    if (y + 30 > bottom) { pdf.addPage(); y = 16; }
    drawHead();
    pdf.setFont("helvetica", "normal").setFontSize(7.5);
    if (!body.length) { pdf.text("Aucune donnée sur la période.", left, y); y += 6; }
    for (const row of body) {
      const cells = row.map((cell) => pdf.splitTextToSize(text(cell), colWidth - 2) as string[]);
      const height = Math.max(...cells.map((c) => c.length), 1) * 3.4 + 2.4;
      if (y + height > bottom) {
        pdf.addPage();
        y = 16;
        drawHead();
        pdf.setFont("helvetica", "normal").setFontSize(7.5);
      }
      cells.forEach((lines, n) => pdf.text(lines, left + 1 + n * colWidth, y));
      y += height;
      pdf.setDrawColor(228).line(left, y - 3, left + width, y - 3);
    }
    y += 8;
  }
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setFontSize(7).setTextColor(110).text(`Document interne confidentiel · page ${page} / ${pages}`, left + width, 203, { align: "right" });
  }
  return pdf;
}
export async function downloadProfitPdf(fileName: string, title: string, period: string, sheets: ReportSheet[], note: string) {
  (await createProfitPdf(title, period, sheets, note)).save(fileName);
}
export async function downloadProfitExcel(fileName: string, sheets: ReportSheet[]) {
  const { default: writeExcelFile } = await import("write-excel-file/browser");
  await writeExcelFile(sheets.map((s) => ({ sheet: s.sheet, data: s.rows }))).toFile(fileName);
}
