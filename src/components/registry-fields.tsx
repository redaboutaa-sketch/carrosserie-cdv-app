import { useEffect, useId, useState, type ReactNode } from "react";
import { Building2, TriangleAlert } from "lucide-react";
import { countries, emailSuggestion, energies, phoneE164, phoneParts, plateFormat, plateKinds, siretOk } from "@/lib/quality";
import { customerKinds, isPro, plateKey, type Customer, type CustomerInput, type Errors, type Vehicle, type VehicleInput } from "@/lib/registry";
import { findCompany, searchAddress, type FoundAddress } from "@/lib/public-directories";
import { DEMO_BUILD } from "@/lib/demo";

/** Champ avec étoile, exemple et erreur juste en dessous. `data-champ` permet d’ouvrir un formulaire sur le bon champ. */
export function Input({ label, name, required, hint, error, warning, wide, children }: { label: string; name: string; required?: boolean | undefined; hint?: ReactNode; error?: string | undefined; warning?: ReactNode; wide?: boolean; children: (p: { id: string; "aria-invalid": boolean; "aria-describedby": string; "aria-required": boolean }) => ReactNode }) {
  const id = useId();
  return (
    <div className={`form-field qd-field${error ? " invalid" : ""}${wide ? " wide" : ""}`} data-champ={name}>
      <label htmlFor={id}>{label}{required && <b aria-hidden> *</b>}</label>
      {children({ id, "aria-invalid": !!error, "aria-describedby": `${id}-aide`, "aria-required": !!required })}
      <div id={`${id}-aide`}>
        {error ? <p className="qd-error" role="alert">{error}</p> : warning ? <p className="qd-warning">{warning}</p> : hint ? <p className="qd-hint">{hint}</p> : null}
      </div>
    </div>
  );
}
/** Place le curseur sur le premier champ en erreur, ou sur le champ demandé. */
export function focusField(root: HTMLElement | null, name: string) {
  const el = root?.querySelector<HTMLElement>(`[data-champ="${CSS.escape(name)}"] :is(input,select,textarea)`);
  el?.scrollIntoView({ block: "center" });
  el?.focus({ preventScroll: true });
  return !!el;
}

function PhoneInput({ value, onChange, field }: { value: string; onChange: (v: string) => void; field: object }) {
  const [part, setPart] = useState(() => phoneParts(value));
  const put = (next: typeof part) => {
    setPart(next);
    onChange(next.text.trim() ? (phoneE164(next.text, next.country) ?? next.text) : "");
  };
  return (
    <div className="qd-phone">
      <select aria-label="Pays du numéro" value={part.country} onChange={(e) => put({ ...part, country: e.target.value })}>
        {countries.map((c) => <option key={c.code} value={c.code}>{c.name} {c.dial}</option>)}
      </select>
      <input {...field} type="tel" inputMode="tel" autoComplete="off" maxLength={30} placeholder={part.country === "FR" ? "06 12 34 56 78" : ""} value={part.text} onChange={(e) => put({ ...part, text: e.target.value })} />
    </div>
  );
}

type Place = { address: string; postal_code: string; city: string; country: string };
function AddressInput({ value, onPick, onChange, field, country }: { value: string; country: string; onChange: (v: string) => void; onPick: (a: FoundAddress) => void; field: object }) {
  const [found, setFound] = useState<FoundAddress[]>([]);
  const [typed, setTyped] = useState("");
  useEffect(() => {
    if (DEMO_BUILD || country !== "FR" || typed.trim().length < 5) return setFound([]);
    const stop = new AbortController();
    const t = setTimeout(() => void searchAddress(typed, stop.signal).then((r) => !stop.signal.aborted && setFound(r), () => setFound([])), 350);
    return () => { clearTimeout(t); stop.abort(); };
  }, [typed, country]);
  return (
    <div className="qd-suggest" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFound([])}>
      <input {...field} autoComplete="off" maxLength={500} value={value} onChange={(e) => { setTyped(e.target.value); onChange(e.target.value); }} />
      {found.length > 0 && <ul>{found.map((a) => <li key={a.label}><button type="button" onClick={() => { setFound([]); setTyped(""); onPick(a); }}>{a.label}</button></li>)}</ul>}
    </div>
  );
}
function CountrySelect({ value, onChange, field }: { value: string; onChange: (v: string) => void; field: object }) {
  return (
    <select {...field} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choisir un pays</option>
      {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
    </select>
  );
}
function AddressFields<T extends Place & { address_extra: string }>({ value, set, errors, hint }: { value: T; set: (p: Partial<Place & { address_extra: string }>) => void; errors: Errors; hint: string }) {
  return (
    <>
      <Input label="Numéro et voie" name="address" error={errors["address"]} hint={hint} wide>
        {(f) => <AddressInput field={f} country={value.country} value={value.address} onChange={(address) => set({ address })} onPick={(a) => set({ address: a.address, postal_code: a.postal_code, city: a.city })} />}
      </Input>
      <Input label="Complément d’adresse" name="address_extra">{(f) => <input {...f} maxLength={200} value={value.address_extra} onChange={(e) => set({ address_extra: e.target.value })} />}</Input>
      <Input label="Code postal" name="postal_code" error={errors["postal_code"]}>{(f) => <input {...f} maxLength={20} autoComplete="off" value={value.postal_code} onChange={(e) => set({ postal_code: e.target.value })} />}</Input>
      <Input label="Ville" name="city" error={errors["city"]}>{(f) => <input {...f} maxLength={200} autoComplete="off" value={value.city} onChange={(e) => set({ city: e.target.value })} />}</Input>
    </>
  );
}

export function CustomerFields({ value, onChange, errors, before }: { value: CustomerInput; onChange: (v: CustomerInput) => void; errors: Errors; before?: Customer | null }) {
  const set = (p: Partial<CustomerInput>) => onChange({ ...value, ...p });
  const pro = isPro(value.kind), typo = emailSuggestion(value.email);
  const [company, setCompany] = useState<"" | "busy" | string>("");
  const input = (name: "first_name" | "last_name" | "company", label: string, placeholder = "") => (
    <Input label={label} name={name} required error={errors[name]}>{(f) => <input {...f} autoComplete="off" maxLength={name === "company" ? 200 : 100} placeholder={placeholder} value={value[name]} onChange={(e) => set({ [name]: e.target.value })} />}</Input>
  );
  const lookup = async () => {
    setCompany("busy");
    try {
      const c = await findCompany(value.siret);
      setCompany(!c ? "Aucun établissement trouvé avec ce SIRET. Vous pouvez remplir la fiche à la main." : c.closed ? `${c.company} : établissement déclaré fermé. Vérifiez le SIRET.` : "Fiche remplie depuis l’annuaire public des entreprises. Vérifiez-la.");
      if (c && !c.closed) set({ company: c.company, ...(value.address ? {} : { address: c.address, postal_code: c.postal_code, city: c.city, country: "FR" }) });
    } catch {
      setCompany("Annuaire momentanément indisponible. Remplissez la fiche à la main.");
    }
  };
  return (
    <>
      <p className="qd-hint">Les champs marqués <b className="qd-star">*</b> sont obligatoires.</p>
      {before && !before.first_name && !before.last_name && <p className="qd-old">Ancienne fiche au nom de « {before.name} ». Indiquez le prénom et le nom quand vous les connaissez.</p>}
      <div className="form-grid">
        <Input label="Type de client" name="kind" required>{(f) => <select {...f} value={value.kind} onChange={(e) => set({ kind: e.target.value as CustomerInput["kind"] })}>{customerKinds.map((k) => <option key={k}>{k}</option>)}</select>}</Input>
        <Input label="Pays" name="country" required error={errors["country"]}>{(f) => <CountrySelect field={f} value={value.country} onChange={(country) => set({ country })} />}</Input>
        {pro && <>
          <Input label="SIRET" name="siret" required={["", "FR"].includes(value.country)} error={errors["siret"]} hint={company && company !== "busy" ? company : "14 chiffres"}>
            {(f) => <div className="qd-inline"><input {...f} inputMode="numeric" autoComplete="off" maxLength={20} placeholder="732 829 320 00074" value={value.siret} onChange={(e) => { setCompany(""); set({ siret: e.target.value }); }} />
              {!DEMO_BUILD && siretOk(value.siret) && <button type="button" className="button secondary small" disabled={company === "busy"} onClick={() => void lookup()}><Building2 size={14} /> {company === "busy" ? "Recherche…" : "Remplir"}</button>}</div>}
          </Input>
          {input("company", "Raison sociale")}
          <Input label="N° de TVA intracommunautaire" name="vat_number" error={errors["vat_number"]} hint="Si l’entreprise est assujettie à la TVA">{(f) => <input {...f} autoComplete="off" maxLength={20} value={value.vat_number} onChange={(e) => set({ vat_number: e.target.value })} />}</Input>
        </>}
        {input("first_name", pro ? "Prénom du contact" : "Prénom", "Anne-Marie")}
        {input("last_name", pro ? "Nom du contact" : "Nom", "D’Hondt")}
        <Input label="Téléphone" name="phone" required error={errors["phone"]}>{(f) => <PhoneInput field={f} value={value.phone} onChange={(phone) => set({ phone })} />}</Input>
        <Input label="E-mail" name="email" required error={errors["email"]} warning={typo && <>Vouliez-vous écrire <button type="button" className="text-button" onClick={() => set({ email: typo })}>{typo}</button> ?</>}>
          {(f) => <input {...f} type="email" inputMode="email" autoComplete="off" maxLength={254} placeholder="prenom.nom@orange.fr" value={value.email} onChange={(e) => set({ email: e.target.value.replace(/\s/g, "") })} />}
        </Input>
        <AddressFields value={value} set={set} errors={errors} hint="L’adresse complète est demandée avant de finaliser un devis" />
      </div>
      <label className="qd-check"><input type="checkbox" checked={!!value.billing_address} onChange={(e) => set({ billing_address: e.target.checked ? { name: "", address: "", address_extra: "", postal_code: "", city: "", country: value.country || "FR" } : null })} /> Adresse de facturation différente</label>
      {value.billing_address && (
        <div className="form-grid qd-sub">
          <Input label="Facturer au nom de" name="billing_name" hint="Laissez vide si c’est le client">{(f) => <input {...f} maxLength={200} value={value.billing_address!.name} onChange={(e) => set({ billing_address: { ...value.billing_address!, name: e.target.value } })} />}</Input>
          <Input label="Pays" name="billing_country">{(f) => <CountrySelect field={f} value={value.billing_address!.country} onChange={(country) => set({ billing_address: { ...value.billing_address!, country } })} />}</Input>
          <AddressFields value={value.billing_address} set={(p) => set({ billing_address: { ...value.billing_address!, ...p } })} errors={{}} hint="" />
        </div>
      )}
      <Input label="Notes client" name="notes">{(f) => <textarea {...f} rows={2} maxLength={5000} value={value.notes} onChange={(e) => set({ notes: e.target.value })} />}</Input>
    </>
  );
}

/** Fiches proches : on réutilise, ou l’on explique pourquoi en créer une autre. */
export function TwinNotice({ twins, use, reason, setReason, error }: { twins: Customer[]; use?: ((c: Customer) => void) | undefined; reason: string; setReason: (v: string) => void; error?: string | undefined }) {
  if (!twins.length) return null;
  return (
    <div className="dos-note warn" role="alert">
      <TriangleAlert size={18} />
      <div>
        <b>Ce client existe peut-être déjà</b>
        {twins.slice(0, 3).map((c) => <p key={c.id}>{c.name} · {c.phone || c.email} {use && <button type="button" className="text-button" onClick={() => use(c)}>Utiliser cette fiche</button>}</p>)}
        <Input label="S’il s’agit d’une autre personne, expliquez pourquoi" name="duplicate_reason" error={error}>{(f) => <input {...f} maxLength={300} placeholder="Ex. conjoint, même téléphone" value={reason} onChange={(e) => setReason(e.target.value)} />}</Input>
      </div>
    </div>
  );
}

export function VehicleFields({ value, onChange, errors, before, vehicles, customers, intake = false }: { value: VehicleInput; onChange: (v: VehicleInput) => void; errors: Errors; before?: Vehicle | null; vehicles: Vehicle[]; customers: Customer[]; intake?: boolean }) {
  const set = (p: Partial<VehicleInput>) => onChange({ ...value, ...p });
  const list = useId();
  const uniq = (rows: string[]) => [...new Set(rows.map((r) => r.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const twin = value.vin && vehicles.find((v) => v.vin === value.vin && v.id !== before?.id);
  const samePlate = !intake && plateKey(value.plate) && vehicles.find((v) => plateKey(v.plate) === plateKey(value.plate) && v.id !== before?.id);
  const field = (name: "brand" | "model" | "engine" | "color" | "paint_code", label: string, more: { required?: boolean; hint?: string; options?: string[]; placeholder?: string } = {}) => (
    <Input label={label} name={name} required={more.required} error={errors[name]} hint={more.hint}>
      {(f) => <><input {...f} autoComplete="off" maxLength={name === "engine" ? 200 : name === "paint_code" ? 40 : name === "color" ? 60 : 100} placeholder={more.placeholder} {...(more.options ? { list: `${list}-${name}` } : {})} value={value[name]} onChange={(e) => set({ [name]: e.target.value })} />
        {more.options && <datalist id={`${list}-${name}`}>{more.options.map((o) => <option key={o} value={o} />)}</datalist>}</>}
    </Input>
  );
  const plateKind = (
    <>
        <Input label="Type d’immatriculation" name="plate_kind">{(f) => <select {...f} value={value.plate_kind} onChange={(e) => set({ plate_kind: e.target.value as VehicleInput["plate_kind"] })}>{Object.entries(plateKinds).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Input>
        {value.plate_kind && <Input label="Précision sur ce cas particulier" name="plate_note" required error={errors["plate_note"]}>{(f) => <input {...f} maxLength={500} placeholder="Ex. véhicule immatriculé en Belgique" value={value.plate_note} onChange={(e) => set({ plate_note: e.target.value })} />}</Input>}
    </>
  );
  const papers = (
    <>
        <Input label="VIN (numéro de série)" name="vin" error={errors["vin"] ?? (twin ? `Ce VIN figure déjà sur la fiche ${twin.plate}` : undefined)} hint={`Repère E de la carte grise · ${value.vin.length}/17. Demandé avant la réception`}>
          {(f) => <input {...f} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={25} value={value.vin} onChange={(e) => set({ vin: e.target.value.toUpperCase().replace(/[\s-]/g, "") })} />}
        </Input>
        <Input label="VIN absent ou ancien : motif" name="vin_note" hint="Seulement si le véhicule n’a pas de VIN à 17 caractères">{(f) => <input {...f} maxLength={500} value={value.vin_note} onChange={(e) => set({ vin_note: e.target.value })} />}</Input>
        <Input label="Première immatriculation" name="first_registration" error={errors["first_registration"]} hint="Repère B. Demandée avant la réception">{(f) => <input {...f} type="date" value={value.first_registration} onChange={(e) => set({ first_registration: e.target.value })} />}</Input>
        <Input label="Énergie" name="energy" hint="Repère P.3. Demandée avant la réception">{(f) => <select {...f} value={value.energy} onChange={(e) => set({ energy: e.target.value })}><option value="">Non renseignée</option>{energies.map((k) => <option key={k}>{k}</option>)}</select>}</Input>
        {field("color", "Couleur", { hint: "Demandée avant la réception", placeholder: "Gris métallisé" })}
        {field("paint_code", "Code peinture", { hint: "Demandé avant des travaux de peinture" })}
    </>
  );
  return (
    <>
      {!intake && <>
        <p className="qd-hint">Les champs marqués <b className="qd-star">*</b> sont obligatoires.</p>
        <Input label="Client propriétaire" name="customer_id" required error={errors["customer_id"]}>
          {(f) => <select {...f} value={value.customer_id} onChange={(e) => set({ customer_id: e.target.value, change_owner: false })}><option value="">Choisir un client</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.kind}</option>)}</select>}
        </Input>
        {before && before.customer_id !== value.customer_id && <div data-champ="change_owner"><label className="qd-check"><input type="checkbox" checked={!!value.change_owner} onChange={(e) => set({ change_owner: e.target.checked })} /> Je confirme le changement de propriétaire. L’ancien client garde son historique.</label>{errors["change_owner"] && <p className="qd-error" role="alert">{errors["change_owner"]}</p>}</div>}
      </>}
      <div className="form-grid">
        {!intake && <Input label={value.plate_kind === "non_immatricule" ? "Repère du véhicule" : "Immatriculation"} name="plate" required error={errors["plate"] ?? (samePlate ? "Cette immatriculation possède déjà une fiche" : undefined)} hint={value.plate_kind === "non_immatricule" ? "Un repère interne, qui n’est pas une immatriculation" : "AB-123-CD ou 123 ABC 59"}>
          {(f) => <input {...f} autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={20} value={value.plate} onChange={(e) => set({ plate: e.target.value.toUpperCase() })} onBlur={() => !value.plate_kind && plateFormat(value.plate) && set({ plate: plateFormat(value.plate)! })} />}
        </Input>}
        {!intake && plateKind}
        {field("brand", "Marque", { required: true, options: uniq(vehicles.map((v) => v.brand)) })}
        {field("model", "Modèle", { required: true, options: uniq(vehicles.filter((v) => v.brand.toLowerCase() === value.brand.toLowerCase()).map((v) => v.model)) })}
        {!intake && papers}
        {!intake && field("engine", "Motorisation", { placeholder: "1.5 dCi 90" })}
        {!intake && <Input label="Kilométrage" name="mileage" error={errors["mileage"]} hint={value.mileage ? undefined : "0 = inconnu"}>{(f) => <input {...f} inputMode="numeric" value={String(value.mileage)} onChange={(e) => set({ mileage: Number(e.target.value.replace(/\D/g, "").slice(0, 7)) })} />}</Input>}
        {before && value.mileage < before.mileage && <Input label="Motif de la baisse du kilométrage" name="mileage_reason" required>{(f) => <input {...f} maxLength={200} placeholder="Ex. erreur de saisie, compteur remplacé" value={value.mileage_reason ?? ""} onChange={(e) => set({ mileage_reason: e.target.value })} />}</Input>}
      </div>
      {intake && (
        <details className="pil-more" open={!!(errors["plate"] || errors["plate_note"] || errors["vin"] || errors["first_registration"] || errors["color"]) || undefined}>
          <summary>Plaque étrangère ou particulière, carte grise, couleur (à compléter avant la réception)</summary>
          <div className="form-grid">{plateKind}{papers}</div>
        </details>
      )}
      {!intake && <Input label="Notes véhicule" name="notes">{(f) => <textarea {...f} rows={2} maxLength={5000} value={value.notes} onChange={(e) => set({ notes: e.target.value })} />}</Input>}
    </>
  );
}
