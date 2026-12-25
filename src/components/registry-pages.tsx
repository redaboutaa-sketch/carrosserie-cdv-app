import { toTask } from "@/lib/workshop";
import { isOffice, isSupervisor } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, ClientOnly } from "@tanstack/react-router";
import {
  Plus,
  Search,
  Users,
  Car,
  ArrowLeft,
  ArrowRight,
  Pencil,
  FileText,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { WorkshopShell } from "./workshop-shell";
import { CaseTeam } from "./pilotage/assign";
import { useWorkshop } from "./workshop-provider";
import { useRegistry } from "./registry-provider";
import { Field, Modal } from "./workshop-dialogs";
import { Plate, StatusBadge, dateLabel } from "./workshop-shared";
import {
  customerKinds,
  customerSchema,
  vehicleSchema,
  plateKey,
  canLinkCase,
  type Customer,
  type Vehicle,
} from "@/lib/registry";
import { caseStatus, type Case, type Task } from "@/lib/workshop";
import { supabase } from "@/lib/supabase";
export type RegistrySearch = {
  q?: string | undefined;
  kind?: string | undefined;
  id?: string | undefined;
  page?: number | undefined;
};
export function RegistryPage({
  mode,
  search,
  change,
}: {
  mode: "clients" | "vehicules";
  search: RegistrySearch;
  change: (p: RegistrySearch) => void;
}) {
  const w = useWorkshop(),
    r = useRegistry();
  const [form, setForm] = useState<"customer" | "vehicle" | null>(null),
    [editing, setEditing] = useState<Customer | Vehicle | null>(null),
    [owner, setOwner] = useState(""),
    [entry, setEntry] = useState<Vehicle | null>(null);
  const customer = r.data.customers.find((c) => mode === "clients" && c.id === search.id),
    vehicle = r.data.vehicles.find((v) => mode === "vehicules" && v.id === search.id);
  const selected = customer ?? vehicle;
  const owned = customer
    ? r.data.vehicles.filter((v) => v.customer_id === customer.id)
    : vehicle
      ? [vehicle]
      : [];
  const ownerRow = vehicle ? r.data.customers.find((c) => c.id === vehicle.customer_id) : undefined;
  const query = (search.q ?? "").toLocaleLowerCase("fr");
  const rows =
    mode === "clients"
      ? r.data.customers.filter(
          (c) =>
            (!search.kind || c.kind === search.kind) &&
            `${c.name} ${c.company} ${c.email} ${c.phone} ${c.city}`
              .toLocaleLowerCase("fr")
              .includes(query),
        )
      : r.data.vehicles.filter(
          (v) =>
            `${v.plate} ${v.vin} ${v.brand} ${v.model} ${r.data.customers.find((c) => c.id === v.customer_id)?.name ?? ""}`
              .toLocaleLowerCase("fr")
              .includes(query) ||
            (plateKey(v.plate).includes(plateKey(query)) && plateKey(query).length > 0),
        );
  const page = Math.min(
    Math.max(1, Math.floor(search.page ?? 1)),
    Math.max(1, Math.ceil(rows.length / 12)),
  );
  function newForm(
    kind: "customer" | "vehicle",
    row: Customer | Vehicle | null = null,
    ownerId = "",
  ) {
    setEditing(row);
    setOwner(ownerId);
    setForm(kind);
  }
  const allowed = DEMO_BUILD || isSupervisor(w.role);
  // Le chef d’atelier consulte les clients et gère les véhicules.
  const editCustomers = DEMO_BUILD || isOffice(w.role);
  return (
    <WorkshopShell>
      {!allowed ? (
        <div className="empty-state">
          <ShieldCheck size={30} />
          <h1>Répertoire réservé à l’accueil</h1>
          <p>Vous conservez l’accès à vos interventions et aux dossiers qui vous sont attribués.</p>
        </div>
      ) : (
        <>
          <div className="page-heading">
            <div>
              <div className="eyebrow">LE RÉPERTOIRE DE VOTRE ATELIER</div>
              <h1>{mode === "clients" ? "Clients" : "Véhicules"}</h1>
              <p>
                {mode === "clients"
                  ? "Les coordonnées, les véhicules et l’historique réunis dans une fiche."
                  : "Une fiche par véhicule, un dossier distinct à chaque entrée."}
              </p>
            </div>
            {(mode === "vehicules" || editCustomers) && (
              <button
                className="button primary"
                onClick={() => newForm(mode === "clients" ? "customer" : "vehicle")}
                disabled={r.loading || r.error || (mode === "vehicules" && !r.data.customers.length)}
              >
                <Plus size={16} />
                {mode === "clients" ? "Ajouter un client" : "Ajouter un véhicule"}
              </button>
            )}
          </div>
          {DEMO_BUILD && (
            <p className="registry-demo">
              Démonstration · fiches fictives, modifications temporaires. Aucun message envoyé.
            </p>
          )}
          {r.error ? (
            <div className="empty-state">
              <h2>Le répertoire n’a pas pu être chargé</h2>
              <button className="button secondary" onClick={r.retry}>
                Réessayer
              </button>
            </div>
          ) : r.loading ? (
            <div className="empty-state">Chargement du répertoire…</div>
          ) : selected ? (
            <>
              <button
                className="text-button registry-back"
                onClick={() => change({ id: undefined })}
              >
                <ArrowLeft size={15} />
                Retour à la liste
              </button>
              <div className="registry-detail-grid">
                <section className="section-card registry-profile">
                  <div className="section-heading">
                    <h2>{customer ? customer.name : <Plate value={vehicle!.plate} />}</h2>
                    {(!customer || editCustomers) && (
                      <button
                        className="button secondary small"
                        onClick={() => newForm(customer ? "customer" : "vehicle", selected)}
                      >
                        <Pencil size={14} />
                        Modifier
                      </button>
                    )}
                  </div>
                  {customer ? (
                    <>
                      <span className="badge neutral">{customer.kind}</span>
                      <dl className="registry-facts">
                        <Fact label="Téléphone" value={customer.phone} />
                        <Fact label="E-mail" value={customer.email} />
                        <Fact
                          label="Adresse"
                          value={[customer.address, customer.postal_code, customer.city]
                            .filter(Boolean)
                            .join(" · ")}
                        />
                        <Fact label="Entreprise" value={customer.company} />
                        <Fact label="SIRET" value={customer.siret} />
                        <Fact label="Notes" value={customer.notes} />
                      </dl>
                    </>
                  ) : (
                    <>
                      <h2 className="registry-model">
                        {vehicle!.brand} {vehicle!.model}
                      </h2>
                      <dl className="registry-facts">
                        <Fact label="Client" value={ownerRow?.name ?? ""} />
                        <Fact label="VIN" value={vehicle!.vin} />
                        <Fact label="Motorisation" value={vehicle!.engine} />
                        <Fact
                          label="Kilométrage"
                          value={`${vehicle!.mileage.toLocaleString("fr-FR")} km`}
                        />
                        <Fact
                          label="Première immatriculation"
                          value={
                            vehicle!.first_registration
                              ? dateLabel(vehicle!.first_registration)
                              : ""
                          }
                        />
                        <Fact label="Notes" value={vehicle!.notes} />
                      </dl>
                      {ownerRow && (
                        <Link
                          to="/clients"
                          search={{ id: ownerRow.id }}
                          className="button secondary"
                        >
                          Ouvrir la fiche client <ArrowRight size={14} />
                        </Link>
                      )}
                    </>
                  )}
                </section>
                <div>
                  <section className="section-card">
                    <div className="section-heading">
                      <h2>{customer ? "Véhicules du client" : "Accueil à l’atelier"}</h2>
                      {customer && (
                        <button
                          className="button secondary small"
                          onClick={() => newForm("vehicle", null, customer.id)}
                        >
                          <Plus size={14} />
                          Ajouter un véhicule
                        </button>
                      )}
                    </div>
                    {customer ? (
                      owned.map((v) => (
                        <Link
                          className="registry-owned"
                          key={v.id}
                          to="/vehicules"
                          search={{ id: v.id }}
                        >
                          <Plate value={v.plate} />
                          <span>
                            {v.brand} {v.model}
                          </span>
                          <ArrowRight size={15} />
                        </Link>
                      ))
                    ) : (
                      <>
                        <p className="form-hint">
                          Les coordonnées de réception sont conservées telles qu’elles étaient lors
                          de chaque entrée.
                        </p>
                        <button className="button primary" onClick={() => setEntry(vehicle!)}>
                          <Plus size={15} />
                          Nouvelle entrée à l’atelier
                        </button>
                      </>
                    )}
                    {customer && !owned.length && (
                      <p className="empty-small">
                        Aucun véhicule rattaché. Ajoutez le premier véhicule de ce client.
                      </p>
                    )}
                  </section>
                  <History key={selected.id} vehicles={owned} selectedVehicle={vehicle ?? null} />
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="vehicles-panel registry-list">
                <div className="table-toolbar">
                  <label className="search-box">
                    <Search size={17} />
                    <ClientOnly fallback={<span>Recherche…</span>}>
                      <input
                        aria-label={
                          mode === "clients"
                            ? "Rechercher un client"
                            : "Rechercher dans les fiches véhicules"
                        }
                        placeholder={
                          mode === "clients"
                            ? "Nom, entreprise, téléphone, e-mail…"
                            : "Plaque, VIN, marque ou client…"
                        }
                        value={search.q ?? ""}
                        onChange={(e) => change({ q: e.target.value, page: 1 })}
                      />
                    </ClientOnly>
                  </label>
                  {mode === "clients" && (
                    <select
                      className="registry-filter"
                      aria-label="Type de client"
                      value={search.kind ?? ""}
                      onChange={(e) => change({ kind: e.target.value, page: 1 })}
                    >
                      <option value="">Tous les types</option>
                      {customerKinds.map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  )}
                  <span className="muted">
                    {rows.length} {mode === "clients" ? "clients" : "véhicules"}
                  </span>
                </div>
                <div className="registry-card-grid">
                  {rows.slice((page - 1) * 12, page * 12).map((row) => {
                    const c = "kind" in row ? row : null,
                      v = "plate" in row ? row : null;
                    return (
                      <button
                        className="registry-card"
                        key={row.id}
                        onClick={() => change({ id: row.id })}
                      >
                        <span className="registry-card-icon">
                          {c ? <Users size={20} /> : <Car size={20} />}
                        </span>
                        <span className="registry-card-main">
                          {c ? (
                            <>
                              <b>{c.name}</b>
                              <span>
                                {c.company || c.email || c.phone || "Coordonnées à compléter"}
                              </span>
                              <span className="badge neutral">{c.kind}</span>
                            </>
                          ) : (
                            <>
                              <Plate value={v!.plate} />
                              <b>
                                {v!.brand} {v!.model}
                              </b>
                              <span>
                                {r.data.customers.find((c) => c.id === v!.customer_id)?.name}
                              </span>
                            </>
                          )}
                        </span>
                        <ArrowRight size={16} />
                      </button>
                    );
                  })}
                </div>
                {!rows.length && (
                  <div className="empty-state">
                    <h2>
                      {search.q || search.kind ? "Aucun résultat" : "Votre répertoire est vide"}
                    </h2>
                    <p>
                      {mode === "vehicules" && !r.data.customers.length
                        ? "Commencez par ajouter un client dans la rubrique Clients."
                        : "Ajoutez une fiche ou modifiez votre recherche."}
                    </p>
                  </div>
                )}
                <div className="table-footer">
                  <span>
                    Page {page} sur {Math.max(1, Math.ceil(rows.length / 12))}
                  </span>
                  <div>
                    <button
                      className="button secondary small"
                      disabled={page === 1}
                      onClick={() => change({ page: page - 1 })}
                    >
                      Précédente
                    </button>
                    <button
                      className="button secondary small"
                      disabled={page * 12 >= rows.length}
                      onClick={() => change({ page: page + 1 })}
                    >
                      Suivante
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
          {form && (
            <Modal
              title={
                form === "customer"
                  ? editing
                    ? "Modifier le client"
                    : "Ajouter un client"
                  : editing
                    ? "Modifier le véhicule"
                    : "Ajouter un véhicule"
              }
              description="Les fiches sont réservées à l’accueil et à l’encadrement."
              close={() => setForm(null)}
            >
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const p = Object.fromEntries(new FormData(e.currentTarget));
                  try {
                    const parsed =
                      form === "customer"
                        ? customerSchema.safeParse(p)
                        : vehicleSchema.safeParse(p);
                    if (!parsed.success) {
                      toast.error(parsed.error.issues[0]?.message ?? "Vérifiez les champs");
                      return;
                    }
                    const id =
                      form === "customer"
                        ? await r.saveCustomer(customerSchema.parse(p), editing?.id)
                        : await r.saveVehicle(vehicleSchema.parse(p), editing?.id);
                    setForm(null);
                    if (
                      (form === "customer" && mode === "clients") ||
                      (form === "vehicle" && mode === "vehicules")
                    )
                      change({ id });
                  } catch {}
                }}
              >
                {form === "customer" ? (
                  <CustomerFields row={editing as Customer | null} />
                ) : (
                  <VehicleFields row={editing as Vehicle | null} owner={owner} />
                )}
                <div className="modal-actions">
                  <button type="button" className="button secondary" onClick={() => setForm(null)}>
                    Annuler
                  </button>
                  <button className="button primary" disabled={r.busy}>
                    Enregistrer la fiche
                  </button>
                </div>
              </form>
            </Modal>
          )}
          {entry && (
            <Modal
              title="Nouvelle entrée à l’atelier"
              description={`${entry.plate} · ${entry.brand} ${entry.model}. Un dossier distinct sera créé.`}
              close={() => setEntry(null)}
            >
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const p = Object.fromEntries(new FormData(e.currentTarget)) as Record<
                    string,
                    string
                  >;
                  try {
                    await r.createCase(entry.id, p);
                    setEntry(null);
                  } catch {}
                }}
              >
                <Field
                  label="Date d’entrée"
                  name="entry_date"
                  type="date"
                  required
                  value={new Date().toISOString().slice(0, 10)}
                />
                <label className="form-field">
                  <span>Motif de la visite</span>
                  <textarea name="reason" rows={3} maxLength={2000} />
                </label>
                <label className="form-field">
                  <span>Notes de réception</span>
                  <textarea name="notes" rows={2} maxLength={5000} />
                </label>
                <div className="modal-actions">
                  <button type="button" className="button secondary" onClick={() => setEntry(null)}>
                    Annuler
                  </button>
                  <button className="button primary" disabled={r.busy}>
                    Créer le dossier lié
                  </button>
                </div>
              </form>
            </Modal>
          )}
        </>
      )}
    </WorkshopShell>
  );
}
function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value || "Non renseigné"}</dd>
    </div>
  );
}
function CustomerFields({ row }: { row: Customer | null }) {
  return (
    <>
      <div className="form-grid">
        <label className="form-field">
          <span>Type de client</span>
          <select name="kind" defaultValue={row?.kind ?? "Particulier"}>
            {customerKinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <Field label="Nom du client" name="name" required value={row?.name ?? ""} />
        <Field label="E-mail" name="email" type="email" value={row?.email ?? ""} />
        <Field label="Téléphone" name="phone" type="tel" value={row?.phone ?? ""} />
        <Field label="Adresse" name="address" value={row?.address ?? ""} />
        <Field label="Code postal" name="postal_code" value={row?.postal_code ?? ""} />
        <Field label="Ville" name="city" value={row?.city ?? ""} />
        <Field label="Entreprise" name="company" value={row?.company ?? ""} />
        <Field label="SIRET" name="siret" value={row?.siret ?? ""} />
      </div>
      <label className="form-field">
        <span>Notes client</span>
        <textarea name="notes" rows={2} maxLength={5000} defaultValue={row?.notes ?? ""} />
      </label>
    </>
  );
}
function VehicleFields({ row, owner }: { row: Vehicle | null; owner: string }) {
  const r = useRegistry();
  return (
    <>
      <label className="form-field">
        <span>Client propriétaire *</span>
        <select required name="customer_id" defaultValue={row?.customer_id ?? owner}>
          <option value="">Choisir un client</option>
          {r.data.customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.kind}
            </option>
          ))}
        </select>
      </label>
      <div className="form-grid">
        <Field label="Immatriculation" name="plate" required value={row?.plate ?? ""} />
        <label className="form-field">
          <span>VIN (17 caractères)</span>
          <input name="vin" maxLength={17} defaultValue={row?.vin ?? ""} />
        </label>
        <Field label="Marque" name="brand" required value={row?.brand ?? ""} />
        <Field label="Modèle" name="model" required value={row?.model ?? ""} />
        <Field label="Motorisation" name="engine" value={row?.engine ?? ""} />
        <Field label="Kilométrage" name="mileage" type="number" value={String(row?.mileage ?? 0)} />
        <Field
          label="Première immatriculation"
          name="first_registration"
          type="date"
          value={row?.first_registration ?? ""}
        />
      </div>
      <label className="form-field">
        <span>Notes véhicule</span>
        <textarea name="notes" rows={2} maxLength={5000} defaultValue={row?.notes ?? ""} />
      </label>
      <p className="form-hint">
        Identification automatique par plaque non connectée. Photos et documents restent accessibles
        dans les dossiers liés.
      </p>
    </>
  );
}
function History({
  vehicles,
  selectedVehicle,
}: {
  vehicles: Vehicle[];
  selectedVehicle: Vehicle | null;
}) {
  const w = useWorkshop(),
    r = useRegistry();
  const [page, setPage] = useState(0);
  const ids = vehicles.map((v) => v.id);
  const q = useQuery({
    queryKey: ["vehicle-history", w.user?.id, ids, page],
    enabled: !DEMO_BUILD && !!w.user && ids.length > 0,
    queryFn: async ({ signal }) => {
      const { data, error, count } = await supabase
        .from("cases")
        .select("*", { count: "exact" })
        .in("vehicle_id", ids)
        .order("entry_date", { ascending: false })
        .order("id")
        .range(page * 20, page * 20 + 19)
        .abortSignal(signal);
      if (error) throw error;
      const tasks: Task[] = [];
      if (data?.length)
        for (let offset = 0; ; offset += 200) {
          const result = await supabase
            .from("tasks")
            .select("*,task_members(person_id,timer_started_at),task_dependencies!task_dependencies_task_id_fkey(depends_on)")
            .in(
              "case_id",
              data.map((c) => c.id),
            )
            .order("id")
            .range(offset, offset + 199)
            .abortSignal(signal);
          if (result.error) throw result.error;
          tasks.push(...(result.data ?? []).map(toTask));
          if ((result.data?.length ?? 0) < 200) break;
        }
      return { cases: (data ?? []) as Case[], total: count ?? 0, tasks };
    },
  });
  const demoCases = w.data.cases.filter((c) => !!c.vehicle_id && ids.includes(c.vehicle_id));
  const rows = DEMO_BUILD ? demoCases.slice(page * 20, page * 20 + 20) : (q.data?.cases ?? []),
    total = DEMO_BUILD ? demoCases.length : (q.data?.total ?? 0);
  const candidates = selectedVehicle
    ? w.data.cases.filter((c) => !c.vehicle_id && canLinkCase(c, selectedVehicle))
    : [];
  return (
    <section className="section-card">
      <div className="section-heading">
        <h2>
          <FileText size={17} /> Historique des dossiers
        </h2>
        <span className="count-chip">{total}</span>
      </div>
      <p className="form-hint">
        Chaque entrée conserve son devis, ses interventions, ses photos et documents. Aucun
        rapprochement automatique par nom.
      </p>
      {q.isError ? (
        <p>
          L’historique n’a pas pu être chargé.{" "}
          <button
            className="text-button"
            onClick={() => {
              void q.refetch();
            }}
          >
            Réessayer
          </button>
        </p>
      ) : (
        rows.map((c) => (
          <div key={c.id}>
          <button className="registry-history" onClick={() => w.openCase(c.id)}>
            <span>
              <Plate value={c.plate} />
              <b>
                {dateLabel(c.entry_date)} · {c.reason || "Entrée à l’atelier"}
              </b>
              <span>{c.quote_reference || "Devis non validé"}</span>
            </span>
            <StatusBadge status={caseStatus(c, DEMO_BUILD ? w.data.tasks : (q.data?.tasks ?? []))} />
            <ArrowRight size={15} />
          </button>
          {!c.returned_at && <CaseTeam c={c} />}
          </div>
        ))
      )}
      {!rows.length && !q.isError && (
        <p className="empty-small">
          {!DEMO_BUILD && q.isFetching ? "Chargement…" : "Aucun dossier lié à cette fiche."}
        </p>
      )}
      {total > 20 && (
        <div className="modal-actions">
          <button
            className="button secondary small"
            disabled={page === 0}
            onClick={() => setPage((p) => p - 1)}
          >
            Dossiers précédents
          </button>
          <button
            className="button secondary small"
            disabled={(page + 1) * 20 >= total}
            onClick={() => setPage((p) => p + 1)}
          >
            Dossiers suivants
          </button>
        </div>
      )}
      {!!candidates.length && (
        <>
          <h3>Dossiers de même immatriculation à rattacher</h3>
          <p className="form-hint">
            Vérifiez le client avant de confirmer. Les coordonnées de réception ne seront pas
            modifiées.
          </p>
          {candidates.map((c) => (
            <div className="registry-owned" key={c.id}>
              <span>
                {dateLabel(c.entry_date)} · {c.client_name}
              </span>
              <button
                className="button secondary small"
                disabled={r.busy}
                onClick={async () => {
                  try {
                    await r.linkCase(c.id, selectedVehicle!.id);
                  } catch {}
                }}
              >
                Rattacher ce dossier
              </button>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
