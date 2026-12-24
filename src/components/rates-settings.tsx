import { isAdmin } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { useMemo, useState } from "react";
import { History, Plus, Tags } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useWorkshop } from "./workshop-provider";
import { useQuotes } from "./quotes-provider";
import {
  audienceLabels,
  currentVersions,
  isoDay,
  rateAudiences,
  ratePricings,
  rateCategories,
  pricingUnit,
  upcomingVersions,
  type RateInput,
  type ServiceRate,
} from "@/lib/rates";

const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const day = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString("fr-FR");
const unit = (r: Pick<ServiceRate, "pricing">) => pricingUnit(r.pricing);

export function RatesSettings() {
  const w = useWorkshop();
  const s = useQuotes();
  const today = useMemo(() => isoDay(), []);
  const [form, setForm] = useState<RateInput | null>(null);
  const canEdit = DEMO_BUILD || isAdmin(w.role);
  const current = currentVersions(s.rates, today);
  const upcoming = upcomingVersions(s.rates, today);
  const history = [...s.rates].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const author = (id: string | null) =>
    id === null
      ? "Grille initiale"
      : id === "demo"
        ? "Démonstration"
        : (w.data.people.find((p) => p.id === id)?.display_name ?? "Collaborateur");
  const edit = (r: ServiceRate): RateInput => ({
    service_key: r.service_key,
    label: r.label,
    pricing: r.pricing,
    category: r.category ?? "Carrosserie",
    price: r.price,
    vat_rate: r.vat_rate,
    audience: r.audience,
    active: r.active,
    effective_from: today,
  });
  if (!s.allowed)
    return (
      <section className="section-card">
        <h2>Tarifs et prestations</h2>
        <p>La grille tarifaire est réservée à l’accueil et au responsable.</p>
      </section>
    );
  return (
    <>
      <section className="section-card">
        <div className="section-row">
          <h2>
            <Tags size={18} /> Tarifs et prestations
          </h2>
          {canEdit ? (
            <button
              className="button primary small"
              onClick={() =>
                setForm({
                  service_key: null,
                  label: "",
                  pricing: "Horaire",
                  category: "Carrosserie",
                  price: 0,
                  vat_rate: 20,
                  audience: "Tous",
                  active: true,
                  effective_from: today,
                })
              }
            >
              <Plus size={14} /> Nouvelle prestation
            </button>
          ) : (
            <span className="badge">Modification réservée au responsable</span>
          )}
        </div>
        <p>
          Ces tarifs HT sont proposés automatiquement dans les nouveaux devis. Une modification ne change jamais un
          devis déjà enregistré ni une facture émise.
          {DEMO_BUILD && " Démonstration : les changements disparaissent après une actualisation."}
        </p>
        {s.loading ? (
          <div className="empty-small">Chargement…</div>
        ) : s.error ? (
          <div className="empty-small">La grille tarifaire n’a pas pu être chargée.</div>
        ) : (
          <div className="table-scroll">
            <table className="rates-table">
              <thead>
                <tr>
                  <th>Prestation</th>
                  <th>Clientèle</th>
                  <th>Tarif HT</th>
                  <th>TVA</th>
                  <th>En vigueur depuis</th>
                  <th>État</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {current.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {r.label} <span className="muted">· {r.category ?? "Carrosserie"}</span>
                    </td>
                    <td>{audienceLabels[r.audience]}</td>
                    <td>
                      {eur(r.price)} <span className="muted">{unit(r)}</span>
                    </td>
                    <td>{String(r.vat_rate).replace(".", ",")} %</td>
                    <td>{day(r.effective_from)}</td>
                    <td>
                      <span className={`badge ${r.active ? "success" : "neutral"}`}>{r.active ? "Active" : "Désactivée"}</span>
                    </td>
                    <td>
                      {canEdit && (
                        <button className="text-button" aria-label={`Modifier ${r.label} · ${audienceLabels[r.audience]}`} onClick={() => setForm(edit(r))}>
                          Modifier
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {current.length === 0 && <div className="empty-small">Aucune prestation en vigueur</div>}
          </div>
        )}
        {upcoming.length > 0 && (
          <>
            <h3 className="rates-subtitle">Tarifs à venir</h3>
            {upcoming.map((r) => (
              <p className="form-hint" key={r.id}>
                {r.label} · {audienceLabels[r.audience]} : {eur(r.price)} {unit(r)}, TVA {String(r.vat_rate).replace(".", ",")} %,
                {r.active ? "" : " désactivée,"} à partir du {day(r.effective_from)}
              </p>
            ))}
          </>
        )}
        <p className="form-hint">
          Pour un tarif propre aux assurances, aux professionnels ou aux particuliers, ouvrez « Modifier » puis
          choisissez la clientèle : le tarif général reste appliqué aux autres clients.
        </p>
      </section>
      <section className="section-card">
        <h2>
          <History size={18} /> Historique des modifications
        </h2>
        <div className="table-scroll">
          <table className="rates-table">
            <thead>
              <tr>
                <th>Enregistré le</th>
                <th>Par</th>
                <th>Prestation</th>
                <th>Clientèle</th>
                <th>Tarif HT</th>
                <th>TVA</th>
                <th>Entrée en vigueur</th>
                <th>État</th>
              </tr>
            </thead>
            <tbody>
              {history.map((r) => (
                <tr key={r.id}>
                  <td>{new Date(r.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</td>
                  <td>{author(r.created_by)}</td>
                  <td>{r.label}</td>
                  <td>{audienceLabels[r.audience]}</td>
                  <td>
                    {eur(r.price)} <span className="muted">{unit(r)}</span>
                  </td>
                  <td>{String(r.vat_rate).replace(".", ",")} %</td>
                  <td>{day(r.effective_from)}</td>
                  <td>{r.active ? "Active" : "Désactivée"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {form && (
        <Dialog open onOpenChange={(o) => !o && setForm(null)}>
          <DialogContent className="quote-dialog">
            <DialogTitle>{form.service_key ? "Modifier le tarif" : "Nouvelle prestation"}</DialogTitle>
            <DialogDescription>
              L’enregistrement ajoute une nouvelle version datée à votre nom ; les anciennes versions restent dans
              l’historique.
            </DialogDescription>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await s.saveRate(form);
                  setForm(null);
                } catch {
                  /* le message d’erreur est déjà affiché */
                }
              }}
            >
              <div className="form-grid">
                <label className="form-field">
                  <span>Nom de la prestation *</span>
                  <input value={form.label} maxLength={120} required onChange={(e) => setForm({ ...form, label: e.target.value })} />
                </label>
                <label className="form-field">
                  <span>Clientèle concernée</span>
                  <select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value as RateInput["audience"] })}>
                    {rateAudiences.map((a) => (
                      <option key={a} value={a}>
                        {audienceLabels[a]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span>Type de tarif</span>
                  <select value={form.pricing} onChange={(e) => setForm({ ...form, pricing: e.target.value as RateInput["pricing"] })}>
                    {ratePricings.map((p) => (
                      <option key={p} value={p}>
                        {p === "Horaire" ? "Horaire (par heure)" : p === "Unitaire" ? "Unitaire (à l’unité)" : "Forfaitaire"}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span>Activité</span>
                  <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as RateInput["category"] })}>
                    {rateCategories.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span>Tarif HT (€) *</span>
                  <input type="number" step="0.01" min="0" required value={form.price} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} />
                </label>
                <label className="form-field">
                  <span>TVA applicable (%) *</span>
                  <input type="number" step="0.1" min="0" max="100" required value={form.vat_rate} onChange={(e) => setForm({ ...form, vat_rate: Number(e.target.value) })} />
                </label>
                <label className="form-field">
                  <span>Date d’entrée en vigueur *</span>
                  <input type="date" required value={form.effective_from} onChange={(e) => setForm({ ...form, effective_from: e.target.value })} />
                </label>
              </div>
              <label className="quote-review-check">
                <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Prestation
                active (proposée dans les devis)
              </label>
              <button className="button primary full" disabled={s.savingRate}>
                {s.savingRate ? "Enregistrement…" : "Enregistrer le tarif"}
              </button>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
