import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { useWorkshop } from "@/components/workshop-provider";
import { Plate, dateLabel } from "@/components/workshop-shared";
import { ReceiveButton, visitLabel } from "@/components/reception/gate";
import { quoteStateLabels, receptionSlot } from "@/lib/reception";
import { isExpected, isPresent, quoteAccepted, type Case } from "@/lib/workshop";

/** Venues et départs des véhicules. Une estimation ou un créneau provisoire n’est jamais une réception. */
export function Appointments({ days }: { days: string[] }) {
  const w = useWorkshop();
  const cases = w.data.cases;
  const from = days[0] ?? "", to = days[days.length - 1] ?? "";
  const local = (iso: string) => new Date(iso).toLocaleDateString("sv-SE");
  const inPeriod = (iso?: string | null) => !!iso && local(iso) >= from && local(iso) <= to;
  const waiting = cases.filter(isExpected);
  const by = (key: "estimate_at" | "reception_at") => (a: Case, b: Case) => (a[key] ?? "").localeCompare(b[key] ?? "");
  const slots = waiting.filter((c) => inPeriod(c.reception_at)).sort(by("reception_at"));
  const line = (c: Case, when: ReactNode, extra?: ReactNode, style = "") => (
    <li key={c.id} className={style}>
      <button type="button" onClick={() => w.openCase(c.id)} aria-label={`Ouvrir le dossier ${c.plate}`}><Plate value={c.plate} /><span><b>{when}</b><small>{c.brand} {c.model} · {c.client_name}</small><small>Devis {c.quote_reference ? `${c.quote_reference} · ` : ""}{quoteStateLabels[c.quote_state ?? "aucun"].toLowerCase()}</small></span></button>
      {extra}
    </li>
  );
  const groups: { title: string; rows: ReactNode[]; empty: string }[] = [
    { title: "Estimations", empty: "Aucune estimation prévue.", rows: waiting.filter((c) => inPeriod(c.estimate_at)).sort(by("estimate_at")).map((c) => line(c, visitLabel(c.estimate_at!))) },
    { title: "Réceptions à planifier", empty: "Aucune.", rows: waiting.filter((c) => quoteAccepted(c) && !c.reception_confirmed_at).map((c) => line(c, c.reception_at ? `Créneau à confirmer · ${visitLabel(c.reception_at)}` : "Date à fixer")) },
    { title: "Réceptions prévues", empty: "Aucune réception prévue.", rows: slots.filter((c) => !(quoteAccepted(c) && !c.reception_confirmed_at)).map((c) => {
      const slot = receptionSlot(c);
      return slot === "confirme" ? line(c, visitLabel(c.reception_at!), <ReceiveButton c={c} small />)
        : line(c, visitLabel(c.reception_at!), slot === "bloque" ? <span className="badge warning"><AlertTriangle size={12} /> Bloquée</span> : <span className="badge neutral">Provisoire</span>, "provisoire");
    }) },
    { title: "Restitutions prévues", empty: "Aucune restitution prévue.", rows: cases.filter((c) => isPresent(c) && !!c.expected_return_date && c.expected_return_date >= from && c.expected_return_date <= to).map((c) => line(c, dateLabel(c.expected_return_date!))) },
  ];
  const present = cases.filter(isPresent).length;
  return (
    <section className="section-card atl-visits" aria-label="Rendez-vous des véhicules">
      <div className="section-row"><h2>Rendez-vous des véhicules</h2><span className="badge active">{present} véhicule{present > 1 ? "s" : ""} à l’atelier</span></div>
      <div className="atl-visits-grid">
        {groups.map((g) => <div key={g.title}><h3>{g.title} <span className="count-chip">{g.rows.length}</span></h3>{g.rows.length ? <ul>{g.rows}</ul> : <p className="form-hint">{g.empty}</p>}</div>)}
      </div>
    </section>
  );
}
