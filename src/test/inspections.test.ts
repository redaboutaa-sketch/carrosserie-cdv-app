import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { createInspectionPdf } from "@/lib/inspection-pdf";
import {
  buildChecks,
  compactPath,
  fuelLabel,
  numbered,
  parseContext,
  parseData,
  problems,
  reference,
  scopesFor,
  warnings,
  type ChecklistItem,
  type Inspection,
  type Signature,
} from "@/lib/inspections";
import { bodyTypes, pathCommands, silhouette, views, viewSize } from "@/lib/vehicle-silhouettes";

const damage = (id: string) => ({ id, view: "gauche", x: 0.2, y: 0.6, type: "rayure", note: "" });
const received = parseData({
  at: "2026-12-25T08:00:00Z",
  mileage: 1000,
  level: 50,
  reason: "Choc",
  keys: 2,
  damages: [damage("a"), damage("b")],
});
const returned = parseData({
  ...received,
  damages: [],
  mileage: 1012,
  outcomes: { a: { status: "repare", note: "" }, b: { status: "non_concerne", note: "" } },
  checks: [{ id: "1", label: "Finitions", scope: "toutes", result: "conforme", note: "" }],
  decision: "sans_reserve",
});
const context = parseContext({
  case_number: 7,
  quote_reference: "DEV",
  client_name: "Client Fictif",
  phone: "",
  email: "",
  address: null,
  plate: "AB-123-CD",
  brand: "Marque",
  model: "Modèle",
  vin: "",
  tasks: [{ title: "Peinture", description: "", category: "Peinture", status: "Terminée" }],
  company: null,
});
const messages = (p: { message: string }[]) => p.map((x) => x.message).join(" | ");

describe("états des lieux : règles", () => {
  it("un brouillon vide est lisible et ne peut pas être signé", () => {
    const empty = parseData({});
    expect(empty).toMatchObject({ body: "berline", mileage: null, damages: [] });
    expect(problems("reception", empty)).toHaveLength(5);
    expect(problems("reception", received)).toEqual([]);
  });
  it("restitution : kilométrage, dommages, contrôle et décision sont exigés", () => {
    expect(problems("restitution", returned, received)).toEqual([]);
    expect(messages(problems("restitution", { ...returned, mileage: 999 }, received))).toContain(
      "inférieur",
    );
    expect(messages(problems("restitution", { ...returned, outcomes: {} }, received))).toContain(
      "2 dommages",
    );
    expect(messages(problems("restitution", { ...returned, checks: [] }, received))).toContain(
      "vérifications de sortie",
    );
    expect(
      messages(
        problems(
          "restitution",
          { ...returned, checks: [{ ...returned.checks[0]!, result: "non_conforme" }] },
          received,
        ),
      ),
    ).toContain("non conforme");
    expect(messages(problems("restitution", { ...returned, decision: "" }, received))).toContain(
      "réserve",
    );
    expect(
      messages(
        problems("restitution", { ...returned, decision: "avec_reserve", reserve: " " }, received),
      ),
    ).toContain("Décrivez la réserve");
  });
  it("signale les photos manquantes sans bloquer", () => {
    expect(messages(warnings("reception", received, []))).toMatch(
      /Photos manquantes.*2 dommages sans photo/,
    );
  });
  it("checklist : points propres à chaque prestation, réponses conservées", () => {
    const items: ChecklistItem[] = [
      { id: "v", label: "Collage", scope: "vitrage", position: 2, phase: "controle" },
      { id: "t", label: "Finitions", scope: "toutes", position: 1, phase: "sortie" },
    ];
    expect(scopesFor([{ category: "Pare-brise" }, { category: "Peinture" }])).toEqual([
      "carrosserie",
      "vitrage",
    ]);
    const checks = buildChecks(
      items,
      ["vitrage"],
      [{ id: "t", label: "Ancien", scope: "toutes", result: "conforme", note: "" }],
    );
    expect(checks.map((c) => [c.id, c.label, c.result])).toEqual([
      ["t", "Finitions", "conforme"],
      ["v", "Collage", ""],
    ]);
    expect(buildChecks(items, ["mecanique"], [])).toHaveLength(1);
  });
  it("références, repères et chemins", () => {
    expect(reference("restitution", 7, 2)).toBe("EDL-S-00007-V2");
    expect(numbered(received.damages, 3).map((n) => n.number)).toEqual([4, 5]);
    expect(compactPath("a/b/c.jpg")).toBe("a/b/c-p.jpg");
    expect(fuelLabel(75)).toBe("3/4");
  });
});

describe("silhouettes", () => {
  it.each(bodyTypes.flatMap((b) => views.map((v) => [b, v] as const)))(
    "%s, vue %s : tracé valide dans son cadre",
    (body, view) => {
      const [w, h] = viewSize[view];
      const shapes = silhouette(body, view);
      expect(shapes.length).toBeGreaterThan(5);
      for (const s of shapes)
        for (const { c } of pathCommands(s.d, (x, y) => [x, y]))
          c.forEach((n, i) => {
            expect(Number.isFinite(n)).toBe(true);
            expect(n).toBeGreaterThanOrEqual(-5);
            expect(n).toBeLessThanOrEqual((i % 2 ? h : w) + 5);
          });
    },
  );
});

describe("PDF", () => {
  const PNG =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const sign = (party: Signature["party"]): Signature => ({
    party,
    name: "Personne Fictive",
    quality: "",
    consent_text: "Mention",
    image: PNG,
    signed_at: "2026-12-25T08:00:00Z",
  });
  const base: Inspection = {
    id: "1",
    case_id: "c",
    kind: "reception",
    version: 1,
    status: "signe",
    revision: 1,
    previous_id: null,
    reception_id: null,
    correction_reason: "",
    data: received,
    snapshot: context,
    signed_at: "2026-12-25T08:00:00Z",
    content_sha256: "a".repeat(64),
    pdf_path: null,
    pdf_sha256: null,
    updated_at: "2026-12-25T08:00:00Z",
  };
  /** Texte des flux compressés du PDF. */
  const text = async (inspection: Inspection, signatures: Signature[]) => {
    const pdf = await createInspectionPdf({
      inspection,
      context,
      reception: inspection.kind === "restitution" ? base : null,
      photos: [],
      signatures,
      image: () => null,
    });
    const raw = Buffer.from(pdf.output("arraybuffer")).toString("latin1");
    const streams = [...raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map((m) => {
      try {
        return inflateSync(Buffer.from(m[1]!, "latin1")).toString("latin1");
      } catch {
        return "";
      }
    });
    return raw.slice(0, 8) + streams.join("\n");
  };
  it("réception et restitution sont deux documents distincts et référencés", async () => {
    const [a, b] = await Promise.all([
      text(base, [sign("client"), sign("receptionnaire")]),
      text(
        {
          ...base,
          id: "2",
          kind: "restitution",
          reception_id: "1",
          data: parseData({ ...returned, decision: "avec_reserve", reserve: "Reserve fictive" }),
        },
        [sign("client"), sign("receptionnaire")],
      ),
    ]);
    expect(a.startsWith("%PDF-")).toBe(true);
    expect(a).toContain("EDL-R-00007-V1");
    expect(a).toContain("a".repeat(64));
    expect(b).toContain("EDL-S-00007-V1");
    expect(b).toContain("Reserve fictive");
    expect(b).toContain("renonciation");
  });
  it("une correction sans nouvelle signature du client le dit", async () => {
    const pdf = await text({ ...base, version: 2, correction_reason: "Erreur de saisie" }, [
      { ...sign("receptionnaire"), consent_text: "Mention interne" },
    ]);
    expect(pdf).toContain("Erreur de saisie");
    expect(pdf).toContain("sans nouvelle signature du client");
    expect(pdf).not.toContain("Mention interne");
  });
});
