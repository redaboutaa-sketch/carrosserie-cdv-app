import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, CircleAlert, Minus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isBilling, isLead } from "@/lib/roles";
import { caseStatus, CONTROL, READY } from "@/lib/workshop";
import { deliveryFacts, deliveryGroups, deliverySchema, settled, type Delivery } from "@/lib/delivery";
import type { CaseTab } from "@/lib/journey";
import { useWorkshop } from "@/components/workshop-provider";
import { WorkshopShell } from "@/components/workshop-shell";
import { Plate, dateLabel } from "@/components/workshop-shared";
import { CloseButton } from "@/components/dossier/closing";

export function DeliveryPage() {
  const w = useWorkshop();
  const q = useQuery({
    queryKey: ["atelier", "livraison", w.user?.id],
    enabled: !DEMO_BUILD && !!w.role,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("delivery_board");
      if (error) throw new Error(error.message);
      return deliverySchema.parse(data);
    },
  });
  // Démonstration : mêmes groupes, sans facturation réelle.
  const demo = (): Delivery[] => w.data.cases.flatMap((c) => {
    const s = caseStatus(c, w.data.tasks), own = w.data.tasks.filter((t) => t.case_id === c.id);
    if (s !== CONTROL && s !== READY) return [];
    return [{ id: c.id, plate: c.plate, brand: c.brand, model: c.model, client: c.client_name, returned_at: null, expected: c.expected_return_date ?? null, group: s === READY ? "pret" as const : "controle" as const, tasks: own.length, done: own.length, quality_at: c.quality_checked_at ?? null, declined: false, override: false, email: c.ready_email_status ?? "", entry: true, exit: "aucun" as const, invoices: 1, to_invoice: false, unpaid: false, insured: false, insurance_pending: false, confirmed: false, customer_due: null, insurance_due: null }];
  });
  const list = DEMO_BUILD ? demo() : (q.data ?? []);
  return (
    <WorkshopShell>
      <div className="page-heading"><div><div className="eyebrow">DERNIÈRES ÉTAPES</div><h1>Livraison</h1><p>Contrôler, rendre le véhicule, puis clôturer le dossier.</p></div></div>
      {q.isError && <div className="empty-state"><p>Les livraisons n’ont pas pu être chargées.</p><button className="button secondary" onClick={() => void q.refetch()}>Réessayer</button></div>}
      {!q.isError && (Object.keys(deliveryGroups) as (keyof typeof deliveryGroups)[]).map((g) => {
        const rows = list.filter((d) => d.group === g);
        return (
          <section key={g} className="liv-group" aria-label={deliveryGroups[g]}>
            <h2>{deliveryGroups[g]} <span className="count-chip">{rows.length}</span></h2>
            {g === "restitue" && rows.length > 0 && <p className="form-hint">Le client a repris son véhicule. Le dossier reste ici jusqu’à sa clôture administrative.</p>}
            <div className="liv-grid">{rows.map((d) => <Card key={d.id} d={d} />)}</div>
            {!rows.length && <div className="empty-small">{q.isLoading && !DEMO_BUILD ? "Chargement…" : g === "controle" ? "Aucun contrôle en attente." : g === "pret" ? "Aucun véhicule prêt à rendre." : "Aucun dossier à clôturer."}</div>}
          </section>
        );
      })}
    </WorkshopShell>
  );
}

function Card({ d }: { d: Delivery }) {
  const w = useWorkshop();
  const billing = DEMO_BUILD || isBilling(w.role), lead = DEMO_BUILD || isLead(w.role);
  const clear = settled(d);
  const money = d.to_invoice || d.unpaid;
  const main: { tab: CaseTab; label: string; strong: boolean } = d.group === "controle"
    ? { tab: "controle", label: lead ? "Faire le contrôle" : "Voir le contrôle", strong: lead }
    : d.group === "pret"
      ? money && billing && !d.confirmed ? { tab: "facturation", label: d.to_invoice ? "Facturer" : "Encaisser", strong: true } : { tab: "livraison", label: money && !d.confirmed ? "Voir la livraison" : "Rendre le véhicule", strong: !money || d.confirmed }
      : { tab: "facturation", label: clear || !billing ? "Voir la facturation" : d.to_invoice ? "Facturer" : "Enregistrer le règlement", strong: billing && !clear };
  return (
    <article className="section-card liv-card">
      <header><Plate value={d.plate} /><div><b>{d.brand} {d.model}</b><small>{d.client}{d.returned_at ? ` · rendu le ${dateLabel(d.returned_at.slice(0, 10))}` : d.expected ? ` · prévu le ${dateLabel(d.expected)}` : ""}</small></div></header>
      <ul>
        {deliveryFacts(d).map((f) => (
          <li key={f.label} className={f.state}>
            {f.state === "ok" ? <Check size={15} /> : f.state === "todo" ? <CircleAlert size={15} /> : <Minus size={15} />}
            <span>{f.label}</span><b>{f.value}</b>
          </li>
        ))}
      </ul>
      <footer>
        <Link className={`button small ${main.strong ? "primary" : "secondary"}`} to="/dossiers/$id" params={{ id: d.id }} search={{ onglet: main.tab }}>{main.label} <ArrowRight size={15} /></Link>
        {d.group === "restitue" && <CloseButton caseId={d.id} clear={clear} />}
      </footer>
    </article>
  );
}
