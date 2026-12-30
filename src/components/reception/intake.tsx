import { useRef, useState } from "react";
import { ArrowRight, Car, Search, TriangleAlert, UserCheck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isOffice } from "@/lib/roles";
import { blankCustomer, blankVehicle, customerErrors, plateKey, vehicleErrors, type Customer } from "@/lib/registry";
import { careModes, plateFormat } from "@/lib/quality";
import { CustomerFields, TwinNotice, VehicleFields, focusField } from "@/components/registry-fields";
import { lookupPlate, searchCustomers, similarCustomers } from "@/lib/reception";
import { caseLabel } from "@/lib/inspections";
import { useWorkshop } from "@/components/workshop-provider";
import { useRegistry } from "@/components/registry-provider";
import { Plate, StatusBadge, dateLabel } from "@/components/workshop-shared";
import { caseStatus } from "@/lib/workshop";
import { errorText } from "@/components/inspections/use-inspection";

/** Enregistrement administratif : la plaque retrouve le véhicule et son client, sinon ils sont créés avec le dossier. */
export function Intake({ initial, openCase, received }: { initial: string; openCase: (id: string) => void; received: (id: string) => void }) {
  const w = useWorkshop();
  const r = useRegistry();
  const qc = useQueryClient();
  const [plate, setPlate] = useState(initial.toUpperCase());
  const [again, setAgain] = useState("");
  const [second, setSecond] = useState(false);
  const [car, setCar] = useState(blankVehicle);
  const [chosen, setChosen] = useState<Customer | null>(null);
  const [mode, setMode] = useState<"search" | "new">("search");
  const [change, setChange] = useState(false);
  const [query, setQuery] = useState("");
  const [person, setPerson] = useState(blankCustomer);
  const [twinReason, setTwinReason] = useState("");
  const [shown, setShown] = useState(false);
  const root = useRef<HTMLFormElement>(null);
  const [visit, setVisit] = useState({ care: "", reason: "", mileage: "", expected: "", notes: "", estimate: "" });
  const [busy, setBusy] = useState(false);
  const found = r.loading ? null : lookupPlate(plate, r.data, w.data.cases);
  const office = DEMO_BUILD || isOffice(w.role);
  const known = found?.vehicle;
  const owner = known && !change ? found.owner : chosen;
  const matches = searchCustomers(query, r.data.customers);
  const strong = mode === "new" ? similarCustomers({ name: "", phone: person.phone, email: person.email, siret: person.siret }, r.data.customers) : [];
  const twins = mode === "new" ? [...new Set([...strong, ...similarCustomers({ name: `${person.first_name} ${person.last_name}`, phone: "", email: "" }, r.data.customers)])] : [];
  const blocked = !!found?.open.length && !second;
  /** Tout ce qui manque, dans l’ordre de l’écran. */
  const errors: Record<string, string> = !found || blocked ? {} : {
    ...(known ? {} : vehicleErrors({ ...car, plate, customer_id: "x" })),
    ...(owner ? {} : mode === "new" ? { ...(strong.length && twinReason.trim().length < 5 ? { duplicate_reason: "Utilisez la fiche existante, ou indiquez un motif (5 caractères au moins)" } : {}), ...customerErrors(person) } : { client: "Choisissez un client, ou créez sa fiche" }),
    ...(visit.reason.trim().length < 3 ? { reason: "Renseignez le motif de la demande" } : {}),
    ...(second && again.trim().length < 5 ? { again: "Expliquez pourquoi un second dossier est nécessaire" } : {}),
  };
  const err = (k: string) => (shown && errors[k] ? <p className="qd-error" role="alert">{errors[k]}</p> : null);
  const ready = !!found && !blocked;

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
        const customer = owner?.id ?? (await r.saveCustomer(person));
        const vehicle = known?.id ?? (await r.saveVehicle({ ...car, customer_id: customer, plate, mileage: Number(visit.mileage) || 0 }));
        id = await r.createCase(vehicle, { reason: visit.reason, notes: visit.notes });
      } else {
        const { data, error } = await supabase.rpc("receive_vehicle", {
          p_data: {
            plate: (!car.plate_kind && plateFormat(plate)) || plate, vehicle: car, reason: visit.reason, notes: visit.notes, mileage: visit.mileage, expected_return_date: visit.expected,
            ...(owner ? { customer_id: owner.id } : { customer: { ...person, ...(twinReason.trim() ? { duplicate_reason: twinReason.trim() } : {}) } }),
            ...(change ? { change_owner: "true" } : {}),
            ...(second ? { duplicate_reason: again } : {}),
          },
        });
        if (error) throw new Error(error.message);
        id = data;
        if (visit.care) {
          const care = await supabase.rpc("save_case_quality", { p_case: id, p_data: { care_mode: visit.care } });
          if (care.error) toast.warning(`Prise en charge non enregistrée : ${care.error.message}`);
        }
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
    <form ref={root} noValidate className="rec-form" onSubmit={(e) => {
      e.preventDefault();
      if (!ready || busy) return;
      setShown(true);
      const first = Object.keys(errors)[0];
      if (!first) return void submit();
      toast.error(Object.keys(errors).length > 1 ? `${Object.keys(errors).length} champs sont à compléter` : errors[first]!);
      requestAnimationFrame(() => focusField(root.current, first));
    }}>
      <section className="section-card rec-plate">
        <label className="form-field" data-champ="plate">
          <span>Immatriculation du véhicule</span>
          <input aria-label="Immatriculation du véhicule" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={20} placeholder="AA-123-AA" value={plate} onChange={(e) => retype(e.target.value)} />
          {err("plate")}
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
              : <label className="form-field" data-champ="again"><span>Pourquoi un second dossier ? <b>*</b></span><input maxLength={500} value={again} placeholder="Ex. second sinistre, pris en charge séparément" onChange={(e) => setAgain(e.target.value)} />{err("again")}</label>}
          </div>
        </section>
      )}

      {found && !blocked && (
        <>
          {!known && (
            <section className="section-card">
              <h2>Véhicule</h2>
              <VehicleFields intake value={car} onChange={setCar} errors={shown ? errors : {}} vehicles={r.data.vehicles} customers={r.data.customers} />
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
                    <label className="search-box rec-search" data-champ="client"><Search size={18} /><input aria-label="Rechercher un client" placeholder="Nom, téléphone, e-mail ou entreprise" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
                    <ul className="rec-list">
                      {matches.map((c) => <li key={c.id}><button type="button" onClick={() => setChosen(c)}><b>{c.name}</b><span>{[c.phone, c.email, c.company].filter(Boolean).join(" · ")}</span></button></li>)}
                    </ul>
                    {err("client")}
                    {query.trim() && !matches.length && <p className="form-hint">Aucun client ne correspond.</p>}
                    {office ? <button type="button" className="button secondary" onClick={() => { setPerson({ ...blankCustomer, ...(/^[\d +.]+$/.test(query) ? { phone: query } : query.includes("@") ? { email: query } : { last_name: query }) }); setMode("new"); }}><UserPlus size={17} /> Nouveau client</button>
                      : <p className="form-hint">La création d’un client est réservée à l’accueil et à l’administration.</p>}
                  </>
                ) : (
                  <>
                    <TwinNotice twins={twins} use={setChosen} reason={twinReason} setReason={setTwinReason} error={shown ? errors["duplicate_reason"] : undefined} />
                    <CustomerFields value={person} onChange={setPerson} errors={shown ? errors : {}} />
                    <button type="button" className="text-button" onClick={() => setMode("search")}>Rechercher un client existant</button>
                  </>
                )}
              </>
            )}
          </section>
          <section className="section-card">
            <h2>Demande du client</h2>
            <label className="form-field" data-champ="reason"><span>Motif <b>*</b></span><textarea required rows={2} maxLength={2000} value={visit.reason} placeholder="Ex. choc avant gauche, aile enfoncée" onChange={(e) => setVisit({ ...visit, reason: e.target.value })} />{err("reason")}</label>
            <div className="form-grid">
              {input("Kilométrage", visit.mileage, (mileage) => setVisit({ ...visit, mileage: mileage.replace(/\D/g, "").slice(0, 7) }), { inputMode: "numeric" })}
              {!DEMO_BUILD && <label className="form-field"><span>Qui prend en charge les réparations ?</span><select value={visit.care} onChange={(e) => setVisit({ ...visit, care: e.target.value })}><option value="">À préciser plus tard</option>{Object.entries(careModes).filter(([k]) => k !== "autre").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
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
