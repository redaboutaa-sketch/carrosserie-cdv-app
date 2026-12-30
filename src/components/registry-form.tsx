import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { plateFormat } from "@/lib/quality";
import { similarCustomers } from "@/lib/reception";
import { blankCustomer, blankVehicle, customerErrors, customerSchema, plateKey, vehicleErrors, vehicleSchema, type Customer, type Errors, type Vehicle } from "@/lib/registry";
import { useRegistry } from "./registry-provider";
import { CustomerFields, TwinNotice, VehicleFields, focusField } from "./registry-fields";
import { Modal } from "./workshop-dialogs";

/** Ouverture sur un champ précis : attend que la fenêtre soit posée et son propre focus passé. */
function useStartField(root: React.RefObject<HTMLFormElement | null>, champ: string | undefined) {
  useEffect(() => {
    if (!champ) return;
    const t = setTimeout(() => focusField(root.current, champ), 120);
    return () => clearTimeout(t);
  }, [champ, root]);
}
/** Les saisies sont conservées quand l’enregistrement est refusé. */
function Shell({ title, close, busy, submit, children, root }: { title: string; close: () => void; busy: boolean; submit: () => void; children: React.ReactNode; root: React.RefObject<HTMLFormElement | null> }) {
  return (
    <Modal wide title={title} description="Les fiches sont réservées à l’accueil et à l’encadrement." close={close}>
      <form ref={root} noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {children}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={close}>Annuler</button>
          <button className="button primary" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer la fiche"}</button>
        </div>
      </form>
    </Modal>
  );
}
const report = (root: HTMLFormElement | null, errors: Errors) => {
  const [first, ...rest] = Object.keys(errors);
  if (!first) return;
  toast.error(rest.length ? `${rest.length + 1} champs sont à corriger` : errors[first]!);
  requestAnimationFrame(() => focusField(root, first));
};

export function CustomerDialog({ row, champ, close, saved }: { row: Customer | null; champ?: string | undefined; close: () => void; saved: (id: string) => void }) {
  const r = useRegistry(), root = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState(() => (row ? customerSchema.parse({ ...row, billing_address: row.billing_address ?? null }) : blankCustomer));
  const [reason, setReason] = useState("");
  const [shown, setShown] = useState(!!champ);
  useStartField(root, champ);
  const others = r.data.customers.filter((c) => c.id !== row?.id);
  const changed = !row || row.phone !== value.phone || row.email !== value.email || row.siret !== value.siret;
  const strong = changed ? similarCustomers({ name: "", phone: value.phone, email: value.email, siret: value.siret }, others) : [];
  const twins = changed ? [...new Set([...strong, ...similarCustomers({ name: `${value.first_name} ${value.last_name}`, phone: "", email: "" }, others)])] : [];
  const errors = { ...customerErrors(value, row), ...(strong.length && reason.trim().length < 5 ? { duplicate_reason: "Utilisez la fiche existante, ou indiquez un motif (5 caractères au moins)" } : {}) };
  // Sur une ancienne fiche ouverte pour être complétée, tous les manques sont montrés.
  const visible: Errors = shown ? { ...(champ ? customerErrors(value) : {}), ...errors } : {};
  return (
    <Shell title={row ? "Modifier le client" : "Ajouter un client"} close={close} busy={r.busy} root={root} submit={() => {
      setShown(true);
      if (Object.keys(errors).length) return report(root.current, errors);
      void r.saveCustomer({ ...value, ...(reason.trim() ? { duplicate_reason: reason.trim() } : {}) }, row?.id).then((id) => { close(); saved(id); }, () => undefined);
    }}>
      <TwinNotice twins={twins} use={row ? undefined : (c) => { close(); saved(c.id); }} reason={reason} setReason={setReason} error={visible["duplicate_reason"]} />
      <CustomerFields value={value} onChange={setValue} errors={visible} before={row} />
    </Shell>
  );
}
export function VehicleDialog({ row, owner, champ, close, saved }: { row: Vehicle | null; owner: string; champ?: string | undefined; close: () => void; saved: (id: string) => void }) {
  const r = useRegistry(), root = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState(() => (row ? vehicleSchema.parse(row) : { ...blankVehicle, customer_id: owner }));
  const [shown, setShown] = useState(!!champ);
  useStartField(root, champ);
  const errors = vehicleErrors(value, row);
  if (r.data.vehicles.some((v) => v.id !== row?.id && plateKey(v.plate) === plateKey(value.plate) && plateKey(value.plate))) errors["plate"] = "Cette immatriculation possède déjà une fiche";
  if (value.vin && value.vin !== row?.vin && r.data.vehicles.some((v) => v.id !== row?.id && v.vin === value.vin)) errors["vin"] = "Ce VIN figure déjà sur une autre fiche";
  return (
    <Shell title={row ? "Modifier le véhicule" : "Ajouter un véhicule"} close={close} busy={r.busy} root={root} submit={() => {
      setShown(true);
      if (Object.keys(errors).length) return report(root.current, errors);
      void r.saveVehicle({ ...value, plate: (!value.plate_kind && plateFormat(value.plate)) || value.plate }, row?.id).then((id) => { close(); saved(id); }, () => undefined);
    }}>
      <VehicleFields value={value} onChange={setValue} errors={shown ? { ...(champ ? vehicleErrors(value) : {}), ...errors } : {}} before={row} vehicles={r.data.vehicles} customers={r.data.customers} />
    </Shell>
  );
}
