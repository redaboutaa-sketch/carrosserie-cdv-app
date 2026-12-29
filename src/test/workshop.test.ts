import { describe, it, expect } from "vitest";
import {
  isPresent,
  NO_RECEPTION,
  makeDemo,
  demoAction,
  caseStatus,
  pageOf,
  readyEmailSubject,
  readyEmailText,
  smsStatusLabel,
} from "@/lib/workshop";
describe("Atelier : règles métier", () => {
  it("bloque les interventions tant que le devis n’est pas validé", () => {
    expect(() =>
      demoAction(makeDemo(), "task_add", "demo-3", { title: "Réparation" }, "2026-12-10T10:00:00Z"),
    ).toThrow("Validez le devis");
  });
  it("une pièce manquante bloque la restitution sans SMS", () => {
    const d = makeDemo();
    const c = d.cases.find((c) => c.id === "demo-1")!;
    expect(caseStatus(c, d.tasks)).toBe("En attente de pièces");
    expect(d.sms.filter((s) => s.case_id === c.id)).toHaveLength(0);
    expect(() => demoAction(d, "return", c.id, {}, "2026-12-10T10:00:00Z")).toThrow();
  });
  it("la dernière intervention attend le contrôle qualité, qui seul rend le véhicule prêt, avec un seul SMS", () => {
    let d = demoAction(
      makeDemo(),
      "task_status",
      "t-1-2",
      { status: "Terminée" },
      "2026-12-10T10:00:00Z",
    );
    expect(
      caseStatus(
        d.cases.find((c) => c.id === "demo-1")!,
        d.tasks,
      ),
    ).toBe("En attente de contrôle qualité");
    expect(d.sms.filter((s) => s.case_id === "demo-1")).toHaveLength(0);
    expect(() => demoAction(d, "return", "demo-1", {}, "2026-12-10T10:00:00Z")).toThrow("contrôle qualité");
    d = demoAction(d, "quality", "demo-1", {}, "2026-12-10T10:00:30Z");
    expect(caseStatus(d.cases.find((c) => c.id === "demo-1")!, d.tasks)).toBe("Prêt à restituer");
    expect(
      d.notifications.some((n) => n.title.includes("prêt à restituer") && n.case_id === "demo-1"),
    ).toBe(true);
    d = demoAction(d, "task_status", "t-1-2", { status: "En cours de réparation" }, "2026-12-10T10:01:00Z");
    expect(caseStatus(d.cases.find((c) => c.id === "demo-1")!, d.tasks)).toBe("En réparation");
    d = demoAction(d, "task_status", "t-1-2", { status: "Terminée" }, "2026-12-10T10:02:00Z");
    d = demoAction(d, "quality", "demo-1", {}, "2026-12-10T10:03:00Z");
    expect(d.sms.filter((s) => s.case_id === "demo-1" && s.automatic)).toHaveLength(1);
  });
  it("pagine les historiques sans perdre ni répéter de ligne", () => {
    const rows = Array.from({ length: 45 }, (_, i) => i);
    expect(pageOf(rows, 1, 20)).toEqual({ rows: rows.slice(0, 20), total: 45 });
    expect(pageOf(rows, 3, 20).rows).toEqual([40, 41, 42, 43, 44]);
    expect(pageOf(rows, 4, 20).rows).toEqual([]);
  });
  it("un dossier sans interventions ne devient jamais prêt", () => {
    const d = makeDemo();
    d.tasks = [];
    expect(caseStatus(d.cases[0]!, d.tasks)).toBe("En attente d’affectation");
  });
  it("aucune réception sans devis accepté ; le véhicule attendu n’est pas à l’atelier", () => {
    const at = "2026-12-10T10:00:00Z", sent = "demo-7";
    let d = makeDemo();
    const c = () => d.cases.find((x) => x.id === sent)!;
    expect(c().quote_state).toBe("envoye");
    expect(caseStatus(c(), d.tasks)).toBe("En attente d’acceptation");
    expect(isPresent(c())).toBe(false);
    expect(() => demoAction(d, "receive", sent, {}, at)).toThrow(NO_RECEPTION);
    expect(() => demoAction(d, "visit", sent, { kind: "reception", at, confirm: "true" }, at)).toThrow(NO_RECEPTION);
    d = demoAction(d, "visit", sent, { kind: "reception", at, confirm: "false" }, at);
    expect(caseStatus(c(), d.tasks)).toBe("En attente d’acceptation");
    d = demoAction(d, "quote", sent, { state: "accepte", reference: "D-1", method: "Signature" }, at);
    expect(caseStatus(c(), d.tasks)).toBe("Réception à planifier");
    d = demoAction(d, "visit", sent, { kind: "reception", at, confirm: "true" }, at);
    expect(caseStatus(c(), d.tasks)).toBe("Réception planifiée");
    // Devis annulé : le rendez-vous confirmé tombe avec lui
    const cancelled = demoAction(d, "quote", sent, { state: "annule", reference: "D-1" }, at);
    expect(() => demoAction(cancelled, "receive", sent, {}, at)).toThrow(NO_RECEPTION);
    d = demoAction(d, "receive", sent, {}, at);
    expect(isPresent(c())).toBe(true);
    expect(() => demoAction(d, "receive", sent, {}, at)).toThrow("déjà réceptionné");
  });
  it("bloque la restitution tant que le contrôle qualité n’est pas validé", () => {
    expect(() => demoAction(makeDemo(), "return", "demo-2", {}, "2026-12-10T10:00:00Z")).toThrow("contrôle qualité");
  });
  it("annule le contrôle qualité quand une intervention est rouverte", () => {
    let d = demoAction(makeDemo(), "quality", "demo-2", {}, "2026-12-10T09:00:00Z");
    const task = d.tasks.find((t) => t.case_id === "demo-2")!;
    d = demoAction(d, "task_status", task.id, { status: "En cours de réparation" }, "2026-12-10T09:10:00Z");
    expect(d.cases.find((c) => c.id === "demo-2")!.quality_checked_at).toBeNull();
    d = demoAction(d, "task_status", task.id, { status: "Terminée" }, "2026-12-10T09:20:00Z");
    expect(() => demoAction(d, "return", "demo-2", {}, "2026-12-10T10:00:00Z")).toThrow("contrôle qualité");
  });
  it("la restitution est enregistrée après les réparations et le contrôle qualité", () => {
    const checked = demoAction(makeDemo(), "quality", "demo-2", { notes: "Finitions conformes" }, "2026-12-10T09:30:00Z");
    expect(checked.cases.find((c) => c.id === "demo-2")!.quality_notes).toBe("Finitions conformes");
    const d = demoAction(checked, "return", "demo-2", {}, "2026-12-10T10:00:00Z");
    expect(
      caseStatus(
        d.cases.find((c) => c.id === "demo-2")!,
        d.tasks,
      ),
    ).toBe("Restitué");
  });
  it("un numéro absent crée une alerte et pas un envoi réussi", () => {
    const d = makeDemo();
    d.cases.find((c) => c.id === "demo-1")!.phone = "";
    const done = demoAction(d, "task_status", "t-1-2", { status: "Terminée" }, "2026-12-10T10:00:00Z");
    const r = demoAction(done, "quality", "demo-1", {}, "2026-12-10T10:01:00Z");
    expect(r.sms.find((s) => s.case_id === "demo-1")?.status).toBe("Numéro manquant");
  });
});
describe("E-mail de fin de travaux", () => {
  it("reprend le véhicule, le client et l’adresse exacte de l’atelier", () => {
    const c = makeDemo().cases[0]!;
    expect(readyEmailSubject(c)).toBe("Votre Peugeot 308 est prêt à être récupéré");
    expect(readyEmailText(c)).toContain("Bonjour Thomas Martin");
    expect(readyEmailText(c)).toContain("21 rue de Faches, 59175 Vendeville");
    expect(readyEmailText(c)).toContain("AB-123-CD");
  });
  it("utilise un texte au passé pour un véhicule déjà restitué", () => {
    const c = makeDemo().cases[0]!;
    expect(readyEmailSubject(c, true)).toBe("Votre Peugeot 308 vous a été restitué");
    expect(readyEmailText(c, true)).toContain("vous a bien été restitué");
    expect(readyEmailText(c, true)).not.toContain("est prêt à être récupéré");
  });
  it("identifie toujours le SMS sans prestataire comme simulé", () => {
    expect(smsStatusLabel("Test enregistré")).toBe("SMS simulé");
    expect(smsStatusLabel("Numéro manquant")).toBe("Numéro manquant · SMS simulé");
  });
  it("ne déclenche aucun envoi réel en démonstration", () => {
    const d = demoAction(
      makeDemo(),
      "task_status",
      "t-1-2",
      { status: "Terminée" },
      "2026-12-10T10:00:00Z",
    );
    expect(d.cases.find((c) => c.id === "demo-1")?.ready_email_status).toBe("");
    expect(d.cases.find((c) => c.id === "demo-1")?.ready_email_sent_at).toBeNull();
  });
});
describe("Corrections de réception et affectations", () => {
  it("corrige le téléphone et les notes du dossier", () => {
    const d = demoAction(
      makeDemo(),
      "case_edit",
      "demo-1",
      { phone: "06 98 76 54 32", notes: "Client informé" },
      "2026-12-10T11:00:00Z",
    );
    expect(d.cases.find((c) => c.id === "demo-1")?.phone).toBe("06 98 76 54 32");
    expect(d.events[0]?.title).toContain("réception");
  });
  it("change l’affectation et notifie le technicien", () => {
    const d = demoAction(
      makeDemo(),
      "task_edit",
      "t-1-2",
      { assignee_id: "person-1", description: "Vérifier les plaquettes" },
      "2026-12-10T11:00:00Z",
    );
    expect(d.tasks.find((t) => t.id === "t-1-2")?.assignee_id).toBe("person-1");
    expect(d.notifications[0]?.recipient_id).toBe("person-1");
  });
});
