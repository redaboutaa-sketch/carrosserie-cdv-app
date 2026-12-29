import { useState } from "react";
import { ArrowRight, Car, Search, TriangleAlert, UserCheck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isOffice } from "@/lib/roles";
import { customerKinds, plateKey, type Customer } from "@/lib/registry";
import { lookupPlate, searchCustomers, similarCustomers } from "@/lib/reception";
import { caseLabel } from "@/lib/inspections";
import { useWorkshop } from "@/components/workshop-provider";
import { useRegistry } from "@/components/registry-provider";
import { Plate, StatusBadge, dateLabel } from "@/components/workshop-shared";
import { caseStatus } from "@/lib/workshop";
import { errorText } from "@/components/inspections/use-inspection";

const blank = { kind: "Particulier", name: "", phone: "", email: "", company: "", address: "", postal_code: "", city: "" };

/** Enregistrement administratif : la plaque retrouve le véhicule et son client, sinon ils sont créés avec le dossier. */
export function Intake({ initial, openCase, received }: { initial: string; openCase: (id: string) => void; received: (id: string) => void }) {
  const w = useWorkshop();
  const r = useRegistry();
  const qc = useQueryClient();
  const [plate, setPlate] = useState(initial.toUpperCase());
  const [again, setAgain] = useState("");
  const [second, setSecond] = useState(false);
  const [car, setCar] = useState({ brand: "", model: "", vin: "" });
  const [chosen, setChosen] = useState<Customer | null>(null);
  const [mode, setMode] = useState<"search" | "new">("search");
  const [change, setChange] = useState(false);
  const [query, setQuery] = useState("");
  const [person, setPerson] = useState(blank);
  const [visit, setVisit] = useState({ reason: "", mileage: "", expected: "", notes: "", estimate: "" });
  const [busy, setBusy] = useState(false);
  const found = r.loading ? null : lookupPlate(plate, r.data, w.data.cases);
  const office = DEMO_BUILD || isOffice(w.role);
  const known = found?.vehicle;
  const owner = known && !change ? found.owner : chosen;
  const matches = searchCustomers(query, r.data.customers);
  const twins = mode === "new" ? similarCustomers(person, r.data.customers) : [];
  const blocked = !!found?.open.length && !second;
  const ready =
    !!found && !blocked && (known || (car.brand.trim() && car.model.trim())) && (owner || (mode === "new" && person.name.trim())) && visit.reason.trim().length >= 3 && (!second || again.trim().length >= 5);

  function retype(value: string) {
    setPlate(value.toUpperCase());
    setSecond(false);
    setChange(false);
    setChosen(null);
    setMode("search");
  }
  async function submit() {
    setBusy(true);
    try {
      let id: string | null;
      if (DEMO_BUILD) {
        const customer = owner?.id ?? (await r.saveCustomer({ ...person, siret: "", notes: "" } as Parameters<typeof r.saveCustomer>[0]));
        const vehicle = known?.id ?? (await r.saveVehicle({ customer_id: customer, plate, ...car, engine: "", mileage: Number(visit.mileage) || 0, first_registration: "", notes: "" }));
        id = await r.createCase(vehicle, { reason: visit.reason, notes: visit.notes });
      } else {
        const { data, error } = await supabase.rpc("receive_vehicle", {
          p_data: {
            plate, vehicle: car, reason: visit.reason, notes: visit.notes, mileage: visit.mileage, expected_return_date: visit.expected,
            ...(owner ? { customer_id: owner.id } : { customer: person }),
            ...(change ? { change_owner: "true" } : {}),
            ...(second ? { duplicate_reason: again } : {}),
          },
        });
        if (error) throw new Error(error.message);
        id = data;
        // Le dossier existe déjà : un rendez-vous non enregistré se reprend depuis sa page.
        if (visit.estimate) {
          const planned = await supabase.rpc("plan_visit", { p_case: id, p_kind: "estimation", p_at: new Date(visit.estimate).toISOString() });
          if (planned.error) toast.warning(`Rendez-vous non enregistré : ${planned.error.message}`);
        }
        await Promise.all([["registry"], ["atelier"], ["case-search"], ["vehicle-history"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
        toast.success("Dossier créé · préparez le devis");
      }
      if (id) received(id);
    } catch (e) {
      toast.error(errorText(e, "Le dossier n’a pas pu être créé"));
    } finally {
      setBusy(false);
    }
  }
  const input = (label: string, value: string, set: (v: string) => void, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="form-field">
      <span>{label}{extra.required && <b> *</b>}</span>
      <input maxLength={200} value={value} onChange={(e) => set(e.target.value)} {...extra} />
    </label>
  );

  return (
    <form className="rec-form" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void submit(); }}>
      <section className="section-card rec-plate">
        <label className="form-field">
          <span>Immatriculation du véhicule</span>
          <input aria-label="Immatriculation du véhicule" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={20} placeholder="AA-123-AA" value={plate} onChange={(e) => retype(e.target.value)} />
        </label>
        {r.error ? <p className="form-hint">Le répertoire n’a pas pu être chargé. <button type="button" className="text-button" onClick={r.retry}>Réessayer</button></p> : !found ? <p className="form-hint">Saisissez la plaque : le véhicule et son client sont retrouvés automatiquement.</p> : null}
        {found && known && (
          <div className="rec-found">
            <Car size={20} />
            <div><b>{known.brand} {known.model}</b><span>Véhicule connu · {known.mileage.toLocaleString("fr-FR")} km{found.past ? ` · ${found.past} passage(s) précédent(s)` : ""}</span></div>
          </div>
        )}
        {found && !known && <p className="form-hint">Nouveau véhicule : renseignez la marque et le modèle.</p>}
      </section>

      {found && found.open.length > 0 && (
        <section className="dos-note warn" role="alert">
          <TriangleAlert size={20} />
          <div>
            <b>{found.open.length > 1 ? "Des dossiers sont déjà ouverts" : "Un dossier est déjà ouvert"} pour ce véhicule</b>
            {found.open.map((c) => (
              <p key={c.id} className="rec-open">
                <span>{c.number ? caseLabel(c.number) : "Dossier"} · créé le {dateLabel(c.entry_date)}</span> <StatusBadge status={caseStatus(c, w.data.tasks)} />
                <button type="button" className="button primary small" onClick={() => openCase(c.id)}>Ouvrir ce dossier</button>
              </p>
            ))}
            {!second ? <button type="button" className="text-button" onClick={() => setSecond(true)}>Créer quand même un second dossier</button>
              : <label className="form-field"><span>Pourquoi un second dossier ? <b>*</b></span><input maxLength={500} value={again} placeholder="Ex. second sinistre, pris en charge séparément" onChange={(e) => setAgain(e.target.value)} /></label>}
          </div>
        </section>
      )}

      {found && !blocked && (
        <>
          {!known && (
            <section className="section-card">
              <h2>Véhicule</h2>
              <div className="form-grid">
                {input("Marque", car.brand, (brand) => setCar({ ...car, brand }), { required: true, maxLength: 100 })}
                {input("Modèle", car.model, (model) => setCar({ ...car, model }), { required: true, maxLength: 100 })}
                {input("Numéro de série (facultatif)", car.vin, (vin) => setCar({ ...car, vin: vin.toUpperCase() }), { maxLength: 17 })}
              </div>
            </section>
          )}
          <section className="section-card">
            <h2>Client</h2>
            {owner ? (
              <div className="rec-found">
                <UserCheck size={20} />
                <div><b>{owner.name}</b><span>{[owner.phone, owner.email, owner.company].filter(Boolean).join(" · ") || "Coordonnées à compléter"}</span></div>
                <button type="button" className="text-button" onClick={() => { setChange(!!known); setChosen(null); setMode("search"); }}>{known && !change ? "Ce n’est plus son véhicule" : "Changer"}</button>
              </div>
            ) : (
              <>
                {change && <p className="form-hint">Choisissez le nouveau propriétaire. L’ancien client garde son historique. <button type="button" className="text-button" onClick={() => setChange(false)}>Annuler</button></p>}
                {mode === "search" ? (
                  <>
                    <label className="search-box rec-search"><Search size={18} /><input aria-label="Rechercher un client" placeholder="Nom, téléphone, e-mail ou entreprise" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
                    <ul className="rec-list">
                      {matches.map((c) => <li key={c.id}><button type="button" onClick={() => setChosen(c)}><b>{c.name}</b><span>{[c.phone, c.email, c.company].filter(Boolean).join(" · ")}</span></button></li>)}
                    </ul>
                    {query.trim() && !matches.length && <p className="form-hint">Aucun client ne correspond.</p>}
                    {office ? <button type="button" className="button secondary" onClick={() => { setPerson({ ...blank, ...(/^[\d +.]+$/.test(query) ? { phone: query } : query.includes("@") ? { email: query } : { name: query }) }); setMode("new"); }}><UserPlus size={17} /> Nouveau client</button>
                      : <p className="form-hint">La création d’un client est réservée à l’accueil et à l’administration.</p>}
                  </>
                ) : (
                  <>
                    {twins.length > 0 && (
                      <div className="dos-note warn"><TriangleAlert size={18} /><div><b>Ce client existe peut-être déjà</b>{twins.slice(0, 3).map((c) => <p key={c.id}>{c.name} · {c.phone || c.email} <button type="button" className="text-button" onClick={() => setChosen(c)}>Utiliser cette fiche</button></p>)}</div></div>
                    )}
                    <div className="form-grid">
                      {input("Nom et prénom", person.name, (name) => setPerson({ ...person, name }), { required: true })}
                      {input("Téléphone", person.phone, (phone) => setPerson({ ...person, phone }), { type: "tel", maxLength: 30 })}
                      {input("E-mail (pour prévenir le client)", person.email, (email) => setPerson({ ...person, email }), { type: "email" })}
                      <label className="form-field"><span>Type de client</span><select value={person.kind} onChange={(e) => setPerson({ ...person, kind: e.target.value })}>{customerKinds.map((k) => <option key={k}>{k}</option>)}</select></label>
                    </div>
                    <details className="pil-more"><summary>Entreprise et adresse</summary>
                      <div className="form-grid">
                        {input("Entreprise", person.company, (company) => setPerson({ ...person, company }))}
                        {input("Adresse", person.address, (address) => setPerson({ ...person, address }))}
                        {input("Code postal", person.postal_code, (postal_code) => setPerson({ ...person, postal_code }), { maxLength: 20 })}
                        {input("Ville", person.city, (city) => setPerson({ ...person, city }))}
                      </div>
                    </details>
                    <button type="button" className="text-button" onClick={() => setMode("search")}>Rechercher un client existant</button>
                  </>
                )}
              </>
            )}
          </section>
          <section className="section-card">
            <h2>Demande du client</h2>
            <label className="form-field"><span>Motif <b>*</b></span><textarea required rows={2} maxLength={2000} value={visit.reason} placeholder="Ex. choc avant gauche, aile enfoncée" onChange={(e) => setVisit({ ...visit, reason: e.target.value })} /></label>
            <div className="form-grid">
              {input("Kilométrage", visit.mileage, (mileage) => setVisit({ ...visit, mileage: mileage.replace(/\D/g, "").slice(0, 7) }), { inputMode: "numeric" })}
              {!DEMO_BUILD && input("Rendez-vous d’estimation (facultatif)", visit.estimate, (estimate) => setVisit({ ...visit, estimate }), { type: "datetime-local" })}
              {input("Livraison souhaitée", visit.expected, (expected) => setVisit({ ...visit, expected }), { type: "date" })}
            </div>
            <label className="form-field"><span>Notes internes (facultatif)</span><textarea rows={2} maxLength={5000} value={visit.notes} onChange={(e) => setVisit({ ...visit, notes: e.target.value })} /></label>
          </section>
          <div className="rec-submit">
            <Plate value={plateKey(plate) ? plate : "—"} />
            <button className="button primary" disabled={!ready || busy || w.busy}>{busy ? "Création…" : "Créer le dossier"} <ArrowRight size={17} /></button>
          </div>
        </>
      )}
    </form>
  );
}
