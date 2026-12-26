import { describe, expect, it } from "vitest";
import { canDo, journey, type Facts } from "@/lib/journey";
import { taskDefaults, type Case, type Task } from "@/lib/workshop";

const at = "2026-12-25T10:00:00Z";
const facts = (p: Partial<Facts> = {}): Facts => ({
  reception: "signe", exit: "aucun", quote: null, declined: false,
  parts: { to_validate: 0, to_order: 0, waiting: 0, available: 0 },
  billing: { invoices: 0, to_invoice: false, unpaid: false, insurance_pending: false, drafts: 0, confirmed: false }, ...p,
});
const car = (p: Partial<Case> = {}) => ({ id: "c", plate: "AA", sent_to_workshop_at: at, quote_validated_at: null, returned_at: null, quality_checked_at: null, quote_reference: "", ...p }) as Case;
let n = 0;
const task = (p: Partial<Task> = {}) => ({ ...taskDefaults, id: `t${++n}`, case_id: "c", title: "Peinture", category: "Peinture", status: "À faire", assignee_id: null, planned_start: null, part: "", worked_seconds: 0, timer_started_at: null, ...p }) as Task;
const next = (c: Case, t: Task[] = [], f = facts()) => journey(c, t, f).next?.key;
const state = (key: string, c: Case, t: Task[] = [], f = facts()) => journey(c, t, f).steps.find((s) => s.key === key)!.state;
const ok = { quote_validated_at: at };

describe("parcours du dossier", () => {
  it("suit le parcours normal du début à la fin", () => {
    expect(next(car({ sent_to_workshop_at: null }), [], facts({ reception: "aucun" }))).toBe("etat-des-lieux");
    expect(next(car({ sent_to_workshop_at: null }))).toBe("transmettre");
    expect(next(car())).toBe("devis");
    expect(next(car(), [], facts({ quote: { status: "Brouillon" } }))).toBe("envoyer");
    expect(next(car(), [], facts({ quote: { status: "Envoyé" } }))).toBe("accord");
    expect(next(car(ok))).toBe("creer");
    expect(next(car(ok), [task()])).toBe("affecter");
    expect(next(car(ok), [task({ assignee_id: "p" })])).toBe("planifier");
    expect(next(car(ok), [task({ assignee_id: "p", planned_start: at })])).toBe("travaux");
    const done = [task({ assignee_id: "p", status: "Terminée" })];
    expect(next(car(ok), done)).toBe("controle");
    const checked = car({ ...ok, quality_checked_at: at });
    const bill = (p: object) => facts({ billing: { ...facts().billing!, ...p } });
    expect(next(checked, done, bill({ to_invoice: true }))).toBe("facture");
    expect(next(checked, done, bill({ invoices: 1, unpaid: true }))).toBe("reglement");
    expect(next(checked, done, bill({ invoices: 1, unpaid: true, confirmed: true }))).toBe("restituer");
    expect(next(checked, done, bill({ invoices: 1, insurance_pending: true }))).toBe("restituer");
    expect(next(car({ ...ok, quality_checked_at: at, returned_at: at }), done, bill({ invoices: 1 }))).toBe("cloturer");
    expect(next(car({ ...ok, quality_checked_at: at, returned_at: at, closed_at: at }), done, bill({ invoices: 1 }))).toBeUndefined();
    // Rendu avec un solde : le règlement reste à suivre, même après confirmation.
    expect(next(car({ ...ok, quality_checked_at: at, returned_at: at }), done, bill({ invoices: 1, unpaid: true, confirmed: true }))).toBe("reglement");
  });
  it("diagnostic facultatif, avant ou sans devis", () => {
    expect(state("diagnostic", car())).toBe("facultatif");
    const diag = task({ category: "Diagnostic", before_quote: true });
    expect(state("diagnostic", car(), [diag])).toBe("en-cours");
    expect(next(car(), [diag])).toBe("affecter");
    expect(next(car(), [{ ...diag, assignee_id: "p" }])).toBe("travaux");
    expect(next(car(), [{ ...diag, assignee_id: "p", status: "Terminée" }])).toBe("devis");
    expect(state("diagnostic", car(ok), [{ ...diag, assignee_id: "p", status: "Terminée" }])).toBe("fait");
  });
  it("devis refusé : remontage puis restitution, sans réparation", () => {
    const f = facts({ declined: true, quote: { status: "Refusé" } });
    expect(state("devis", car(), [], f)).toBe("bloque");
    expect(next(car(), [], f)).toBe("restituer");
    expect(next(car(), [task({ category: "Remontage", before_quote: true, assignee_id: "p" })], f)).toBe("travaux");
  });
  it("pièces : valider, commander, réceptionner ; les autres travaux continuent", () => {
    const wait = task({ assignee_id: "p", status: "En attente de pièces", part: "Phare" });
    const parts = (p: object) => facts({ parts: { to_validate: 0, to_order: 0, waiting: 0, available: 0, ...p } });
    expect(next(car(ok), [wait], parts({ to_validate: 1 }))).toBe("valider-pieces");
    expect(next(car(ok), [wait], parts({ to_order: 1 }))).toBe("commander");
    expect(next(car(ok), [wait], parts({ waiting: 1 }))).toBe("receptionner");
    expect(state("travaux", car(ok), [wait])).toBe("bloque");
    expect(journey(car(ok), [wait], facts()).blockers).toEqual(["Peinture : pièce attendue (Phare)"]);
    const run = journey(car(ok), [wait, task({ assignee_id: "q", status: "En cours de réparation" })], parts({ waiting: 1 })).next!;
    expect([run.key, run.people]).toEqual(["travaux", ["q"]]);
  });
  it("retour en arrière : une intervention rouverte annule le contrôle", () => {
    const reopened = [task({ assignee_id: "p", status: "À faire", planned_start: at })];
    expect(state("controle", car({ ...ok, quality_checked_at: at }), reopened)).toBe("a-venir");
    expect(next(car(ok), [task({ assignee_id: "p", status: "Bloquée", block_reason: "Fissure" })])).toBe("debloquer");
  });
  it("dit qui peut agir", () => {
    expect(canDo("administratif", "accueil", "a", [])).toBe(false);
    expect(canDo("administratif", "administratif", "a", [])).toBe(true);
    expect(canDo("encadrement", "accueil", "a", [])).toBe(false);
    expect(canDo("technicien", "peintre", "a", ["a"])).toBe(true);
    expect(canDo("technicien", "peintre", "a", ["b"])).toBe(false);
    expect(canDo("accueil", "chef_atelier", "a", [])).toBe(true);
  });
});
