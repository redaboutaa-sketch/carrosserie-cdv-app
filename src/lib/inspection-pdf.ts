import { cleanText, loadLogoBytes } from "./quote-pdf";
import { company as defaultCompany } from "./quotes";
import {
  caseLabel,
  damageTypes,
  dateTime,
  kilometres,
  levelLabel,
  numbered,
  outcomeLabels,
  photoSlots,
  reference,
  resultLabels,
  rightsNotice,
  type Damage,
  type Inspection,
  type InspectionContext,
  type Photo,
  type Signature,
} from "./inspections";
import {
  bodyLabels,
  pathCommands,
  silhouette,
  toneColors,
  viewLabels,
  viewSize,
  type BodyType,
  type View,
} from "./vehicle-silhouettes";

const M = 12;
const R = 198;
const W = R - M;
const BOTTOM = 276;
const NAVY = [7, 19, 38] as const;
const BLUE = [0, 102, 214] as const;
const CARD = [241, 245, 250] as const;
const BORDER = [214, 222, 231] as const;
const INK = [23, 33, 48] as const;
const MUTED = [88, 102, 118] as const;
const RED = [214, 48, 38] as const;
const ORANGE = [226, 120, 20] as const;
const GREEN = [22, 130, 84] as const;

export type InspectionPdfInput = {
  inspection: Pick<
    Inspection,
    "kind" | "version" | "data" | "signed_at" | "content_sha256" | "correction_reason"
  >;
  context: InspectionContext;
  reception?: Pick<Inspection, "data" | "version" | "signed_at"> | null;
  photos: Photo[];
  signatures: Signature[];
  /** Octets JPEG d’une photo, ou null si elle est illisible. */
  image: (photo: Photo) => Uint8Array | null;
};

/** Fiche d’état des lieux de réception ou de restitution. Même rendu sur le serveur et pour l’aperçu dans le navigateur. */
export async function createInspectionPdf({
  inspection,
  context,
  reception,
  photos,
  signatures,
  image,
}: InspectionPdfInput) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const { kind, data, version } = inspection;
  const out = kind === "restitution";
  const title = out ? "État des lieux de restitution" : "État des lieux de réception";
  const ref = reference(kind, context.case_number, version);
  const issuer = {
    name: context.company?.company_name || defaultCompany.company_name,
    address: context.company?.address || defaultCompany.address,
    siret: context.company?.siret || defaultCompany.siret,
  };
  pdf.setProperties({
    title: `${title} ${ref}`,
    author: issuer.name,
    subject: `Dossier ${caseLabel(context.case_number)}`,
  });
  if (inspection.signed_at) pdf.setCreationDate(new Date(inspection.signed_at));
  const wrap = (s: string, width: number) =>
    pdf.splitTextToSize(cleanText(s || "-"), width) as string[];
  const font = (size: number, color: readonly [number, number, number] = INK, bold = false) =>
    pdf
      .setFont("helvetica", bold ? "bold" : "normal")
      .setFontSize(size)
      .setTextColor(...color);
  let y = 0;
  const room = (h: number) => {
    if (y + h > BOTTOM) {
      pdf.addPage();
      y = 16;
    }
  };
  const heading = (label: string, need = 14) => {
    room(need + 9);
    y += 3;
    pdf.setFillColor(...BLUE).rect(M, y, 1.4, 5, "F");
    font(10.5, INK, true);
    pdf.text(cleanText(label), M + 4, y + 3.9);
    y += 8.5;
  };
  const paragraph = (s: string, indent = 0) => {
    font(9);
    for (const row of wrap(s, W - indent)) {
      room(4.4);
      font(9);
      pdf.text(row, M + indent, y + 3);
      y += 4.3;
    }
  };
  const facts = (rows: [string, string][], columns = 3) => {
    const w = W / columns;
    for (let i = 0; i < rows.length; i += columns) {
      font(9.5, INK, true);
      const cells = rows.slice(i, i + columns).map(([l, v]) => [l, wrap(v, w - 6)] as const);
      const h = 8.2 + Math.max(...cells.map(([, v]) => v.length)) * 4.1;
      room(h);
      pdf.setFillColor(...CARD).rect(M, y, W, h - 1.2, "F");
      cells.forEach(([l, v], k) => {
        font(7.2, MUTED);
        pdf.text(cleanText(l.toUpperCase()), M + 3 + k * w, y + 4);
        font(9.5, INK, true);
        pdf.text(v, M + 3 + k * w, y + 8.6);
      });
      y += h;
    }
    y += 1;
  };

  // En-tête
  pdf
    .setFillColor(...NAVY)
    .rect(0, 0, 210, 40, "F")
    .setFillColor(...BLUE)
    .rect(0, 40, 210, 1.2, "F");
  const logo = await loadLogoBytes();
  if (logo) pdf.addImage(logo, "PNG", 8, 3, 68, 34);
  else
    pdf
      .setTextColor(255)
      .setFont("helvetica", "bold")
      .setFontSize(14)
      .text(cleanText(issuer.name), M, 22);
  pdf
    .setTextColor(255)
    .setFont("helvetica", "bold")
    .setFontSize(16)
    .text(cleanText(title), R, 14, { align: "right" });
  pdf
    .setFontSize(10.5)
    .text(cleanText(`${ref} · Dossier ${caseLabel(context.case_number)}`), R, 21.5, {
      align: "right",
    });
  pdf
    .setFont("helvetica", "normal")
    .setFontSize(9)
    .text(cleanText(`${out ? "Restitution" : "Arrivée"} : ${dateTime(data.at)}`), R, 28, {
      align: "right",
    });
  if (!inspection.signed_at)
    pdf
      .setTextColor(255, 190, 90)
      .setFont("helvetica", "bold")
      .text("PROJET NON SIGNÉ", R, 34.5, { align: "right" });
  else
    pdf.text(cleanText(`Signé le ${dateTime(inspection.signed_at)}`), R, 34.5, { align: "right" });
  y = 45;
  font(8, MUTED);
  pdf.text(
    cleanText(
      [issuer.name, issuer.address.replace(/\n/g, ", "), issuer.siret && `SIRET ${issuer.siret}`]
        .filter(Boolean)
        .join(" · "),
    ),
    M,
    y + 2,
  );
  y += 5;
  if (version > 1) {
    font(8.5, ORANGE, true);
    const rows = wrap(
      `Version ${version}, corrige et remplace la version ${version - 1}. Motif : ${inspection.correction_reason}`,
      W,
    );
    pdf.text(rows, M, y + 2.5);
    y += rows.length * 4 + 1.5;
  }

  heading("Client et véhicule");
  facts([
    ["Client", context.client_name],
    ["Coordonnées", [context.phone, context.email].filter(Boolean).join("\n") || "Non renseignées"],
    ["Adresse", context.address || "Non renseignée"],
    ["Immatriculation", context.plate],
    ["Marque et modèle", `${context.brand} ${context.model}`],
    ["Devis", context.quote_reference || "-"],
  ]);

  if (out && reception) {
    heading("Restitution");
    const km =
      data.mileage !== null && reception.data.mileage !== null
        ? data.mileage - reception.data.mileage
        : null;
    facts([
      ["Kilométrage d'entrée", kilometres(reception.data.mileage)],
      ["Kilométrage de sortie", kilometres(data.mileage)],
      ["Différence", km === null ? "-" : `+ ${kilometres(km)}`],
      ["Niveau à l'entrée", levelLabel(reception.data)],
      ["Niveau à la sortie", levelLabel(data)],
      [
        "Fiche d'entrée",
        `Version ${reception.version}, signée le ${dateTime(reception.signed_at ?? "")}`,
      ],
    ]);
    heading("Travaux réalisés");
    if (!context.tasks.length) paragraph("Aucune intervention enregistrée dans le dossier.");
    for (const t of context.tasks)
      paragraph(
        `- ${t.title} (${t.category}) : ${t.status}${t.description ? `. ${t.description}` : ""}`,
      );
  } else {
    heading("Réception");
    facts([
      ["Kilométrage", kilometres(data.mileage)],
      ["Niveau", levelLabel(data)],
      ["Clés remises", data.keys === null ? "-" : String(data.keys)],
    ]);
    font(8, MUTED, true);
    paragraph(`Motif de l'intervention : ${data.reason}`);
    paragraph(`Accessoires : ${data.accessories.join(", ") || "aucun signalé"}`);
    paragraph(`Objets laissés dans le véhicule : ${data.belongings.trim() || "aucun signalé"}`);
  }

  // Schéma et repères
  const initial = numbered(out ? (reception?.data.damages ?? []) : data.damages);
  const added = out ? numbered(data.damages, initial.length) : [];
  const body: BodyType = out ? (reception?.data.body ?? data.body) : data.body;
  heading(`État de la carrosserie · ${bodyLabels[body]}`, 100);
  const marks = [
    ...initial.map((m) => ({ ...m, color: RED as readonly [number, number, number] })),
    ...added.map((m) => ({ ...m, color: ORANGE as readonly [number, number, number] })),
  ];
  const drawView = (view: View, x: number, top: number, width: number) => {
    const [vw, vh] = viewSize[view];
    const k = width / vw;
    pdf.setDrawColor(60, 70, 84);
    for (const s of silhouette(body, view)) {
      pdf.path(
        pathCommands(s.d, (px, py) => [x + px * k, top + py * k]) as Parameters<typeof pdf.path>[0],
      );
      if (s.tone !== "none") pdf.setFillColor(...toneColors[s.tone]);
      if (s.stroke) pdf.setLineWidth(s.stroke * k * 0.9);
      if (s.tone === "none") pdf.stroke();
      else if (s.stroke) pdf.fillStroke();
      else pdf.fill();
    }
    font(7.5, MUTED);
    pdf.text(cleanText(viewLabels[view]), x + width / 2, top + vh * k + 2.5, { align: "center" });
    for (const m of marks.filter((v) => v.damage.view === view)) {
      const [cx, cy] = [x + m.damage.x * width, top + m.damage.y * vh * k];
      pdf
        .setFillColor(...m.color)
        .setDrawColor(255)
        .setLineWidth(0.4)
        .circle(cx, cy, 2.4, "FD");
      pdf
        .setTextColor(255)
        .setFont("helvetica", "bold")
        .setFontSize(m.number > 9 ? 6 : 7)
        .text(String(m.number), cx, cy + 0.9, { align: "center" });
      pdf.setDrawColor(60, 70, 84);
    }
  };
  drawView("gauche", M, y, 84);
  drawView("droit", M + 100, y, 84);
  y += 41;
  drawView("dessus", M, y, 84);
  drawView("avant", M + 91, y, 44);
  drawView("arriere", M + 140, y, 44);
  y += 46;
  if (out) {
    font(7.5, MUTED);
    pdf.text(
      cleanText(
        "Repères rouges : dommages constatés à la réception. Repères orange : nouveaux dommages constatés à la restitution.",
      ),
      M,
      y,
    );
    y += 4;
  }
  const damageRow = (
    m: { damage: Damage; number: number },
    color: readonly [number, number, number],
    status: string,
  ) => {
    font(9);
    const rows = wrap(
      `${damageTypes[m.damage.type]} · ${viewLabels[m.damage.view]}${m.damage.note ? ` · ${m.damage.note}` : ""}`,
      status ? 112 : W - 10,
    );
    const sub = status ? wrap(status, 58) : [];
    const h = Math.max(rows.length, sub.length) * 4.2 + 2.6;
    room(h);
    pdf.setFillColor(...color).circle(M + 2.6, y + 2.8, 2.2, "F");
    pdf
      .setTextColor(255)
      .setFont("helvetica", "bold")
      .setFontSize(m.number > 9 ? 6 : 7)
      .text(String(m.number), M + 2.6, y + 3.7, { align: "center" });
    font(9);
    pdf.text(rows, M + 7.5, y + 3.8);
    if (sub.length) {
      font(9, INK, true);
      pdf.text(sub, M + 126, y + 3.8);
    }
    y += h;
    pdf
      .setDrawColor(...BORDER)
      .setLineWidth(0.2)
      .line(M, y - 0.6, R, y - 0.6);
  };
  if (!marks.length) paragraph("Aucun dommage apparent signalé.");
  for (const m of initial) {
    const o = out ? data.outcomes[m.damage.id] : undefined;
    damageRow(m, RED, o?.status ? `${outcomeLabels[o.status]}${o.note ? ` : ${o.note}` : ""}` : "");
  }
  for (const m of added) damageRow(m, ORANGE, "Nouveau dommage");

  if (out) {
    if (context.quality) {
      heading("Contrôle qualité de l’atelier");
      font(9);
      const passed = context.quality.checks.filter((k) => k.result === "conforme").map((k) => k.label).join(", ");
      const rows = wrap(`Conforme le ${dateTime(context.quality.at)}${context.quality.by ? ` par ${context.quality.by}` : ""}${passed ? `. Points vérifiés : ${passed}` : ""}.`, R - M);
      room(rows.length * 4.2 + 2);
      font(9);
      pdf.text(rows, M, y + 3.4);
      y += rows.length * 4.2 + 2;
    }
    heading(context.quality ? "Vérifications à la restitution" : "Contrôle qualité");
    for (const c of data.checks) {
      font(9);
      const rows = wrap(`${c.label}${c.note ? ` · ${c.note}` : ""}`, 140);
      const h = rows.length * 4.2 + 2.2;
      room(h);
      font(9);
      pdf.text(rows, M, y + 3.4);
      font(8.5, c.result === "conforme" ? GREEN : c.result === "non_conforme" ? RED : MUTED, true);
      pdf.text(c.result ? resultLabels[c.result] : "-", R, y + 3.4, { align: "right" });
      y += h;
      pdf
        .setDrawColor(...BORDER)
        .setLineWidth(0.2)
        .line(M, y - 0.4, R, y - 0.4);
    }
  }
  heading("Observations");
  paragraph(data.notes.trim() || "Aucune observation.");
  if (out) {
    heading("Décision du client");
    font(9.5, INK, true);
    pdf.text(
      data.decision === "avec_reserve"
        ? "Restitution avec réserve"
        : data.decision === "sans_reserve"
          ? "Restitution sans réserve"
          : "-",
      M,
      y + 3,
    );
    y += 5.5;
    if (data.decision === "avec_reserve") paragraph(`Réserve : ${data.reserve}`);
  }

  // Photographies : trois par ligne, proportions conservées
  if (photos.length) {
    heading(out ? "Photographies à la restitution" : "Photographies à la réception", 56);
    const order = Object.keys(photoSlots);
    const sorted = [...photos].sort(
      (a, b) =>
        order.indexOf(a.slot) - order.indexOf(b.slot) || a.taken_at.localeCompare(b.taken_at),
    );
    const [cw, ch, gap] = [59.3, 44, 4];
    for (let i = 0; i < sorted.length; i += 3) {
      room(ch + 10);
      sorted.slice(i, i + 3).forEach((p, k) => {
        const x = M + k * (cw + gap);
        pdf.setFillColor(...CARD).rect(x, y, cw, ch, "F");
        const bytes = image(p);
        try {
          if (!bytes) throw new Error("absente");
          const { width, height } = pdf.getImageProperties(bytes);
          const s = Math.min(cw / width, ch / height);
          pdf.addImage(
            bytes,
            "JPEG",
            x + (cw - width * s) / 2,
            y + (ch - height * s) / 2,
            width * s,
            height * s,
            p.id,
            "NONE",
          );
        } catch {
          font(8, MUTED);
          pdf.text("Photo illisible", x + cw / 2, y + ch / 2, { align: "center" });
        }
        const mark = p.damage_id ? marks.find((m) => m.damage.id === p.damage_id) : undefined;
        font(7.5, INK, true);
        pdf.text(
          cleanText(mark ? `Dommage n° ${mark.number}` : photoSlots[p.slot]),
          x,
          y + ch + 3.4,
        );
        font(7, MUTED);
        pdf.text(cleanText(dateTime(p.taken_at)), x, y + ch + 6.6);
      });
      y += ch + 10;
    }
  }

  // Signatures
  const consent = signatures.find((s) => s.party === "client")?.consent_text;
  if (signatures.length) {
    heading("Signatures", 58);
    if (consent) paragraph(`« ${consent} »`);
    if (out) {
      font(8, MUTED);
      const rows = wrap(rightsNotice, W);
      pdf.text(rows, M, y + 3);
      y += rows.length * 3.8;
    }
    y += 2;
    room(40);
    const w = (W - 6) / 2;
    (["client", "receptionnaire"] as const).forEach((party, k) => {
      const x = M + k * (w + 6);
      const s = signatures.find((v) => v.party === party);
      pdf
        .setDrawColor(...BORDER)
        .setLineWidth(0.3)
        .roundedRect(x, y, w, 38, 2, 2, "S");
      font(7.5, BLUE, true);
      pdf.text(party === "client" ? "LE CLIENT" : "LE RÉCEPTIONNAIRE", x + 3, y + 4.6);
      if (!s) {
        font(8.5, MUTED);
        pdf.text(
          wrap(
            "Correction enregistrée sans nouvelle signature du client. La version précédente, signée, reste consultable.",
            w - 6,
          ),
          x + 3,
          y + 12,
        );
        return;
      }
      font(9, INK, true);
      pdf.text(wrap(`${s.name}${s.quality ? ` (${s.quality})` : ""}`, w - 6)[0]!, x + 3, y + 9.4);
      pdf.addImage(s.image, "PNG", x + 6, y + 11, w - 12, (w - 12) / 4);
      font(7.5, MUTED);
      pdf.text(
        cleanText(
          `${party === "client" ? "Mention acceptée et signée" : "Exactitude certifiée, signé"} le ${dateTime(s.signed_at)}`,
        ),
        x + 3,
        y + 35.6,
      );
    });
    y += 42;
  }
  if (inspection.content_sha256) {
    room(8);
    font(6.8, MUTED);
    pdf.text(
      cleanText(`Empreinte d'intégrité du contenu signé (SHA-256) : ${inspection.content_sha256}`),
      M,
      y + 2,
    );
  }

  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf
      .setDrawColor(...BORDER)
      .setLineWidth(0.2)
      .line(M, 282, R, 282);
    font(7.5, MUTED);
    pdf.text(cleanText(`${ref} · ${context.plate} · ${context.client_name}`), M, 286.5);
    pdf.text(`${i} / ${pages}`, R, 286.5, { align: "right" });
  }
  return pdf;
}
