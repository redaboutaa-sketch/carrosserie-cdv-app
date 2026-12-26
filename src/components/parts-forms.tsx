import { isSupervisor } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Check, FileUp, PackagePlus, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { Modal } from "./workshop-dialogs";
import { useWorkshop } from "./workshop-provider";
import { useParts } from "./parts-provider";
import {
  dayKey,
  eur,
  partAudiences,
  partMargins,
  partSalePrice,
  quantity,
  type Part,
  type PartPayload,
  type PartRequest,
  type PurchaseOrderLine,
  type SaleMethod,
  type Supplier,
} from "@/lib/parts";

const fileName = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
function CheckField({ name, label, checked, onChange }: { name: string; label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="plan-check"><input name={name} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}</label>;
}

export function SupplierForm({ row, close }: { row: Supplier | null; close: () => void }) {
  const parts = useParts();
  const [form, setForm] = useState<PartPayload>({ ...(row ?? {}), active: row?.active ?? true });
  const set = (key: string, value: string | boolean) => setForm((current) => ({ ...current, [key]: value }));
  const text = (key: string) => typeof form[key] === "string" ? String(form[key]) : "";
  return <Modal title={row ? `Modifier ${row.name}` : "Nouveau fournisseur"} description="Coordonnées, conditions commerciales et délais utilisés pour les commandes." close={close} wide>
    <form onSubmit={async (e) => { e.preventDefault(); try { await parts.act("supplier_save", row?.id ?? null, form); close(); } catch { /* erreur affichée */ } }}>
      <div className="form-grid">
        <label className="form-field"><span>Raison sociale *</span><input required maxLength={160} value={text("name")} onChange={(e) => set("name", e.target.value)} /></label>
        <label className="form-field"><span>Contact commercial</span><input maxLength={160} value={text("contact_name")} onChange={(e) => set("contact_name", e.target.value)} /></label>
        <label className="form-field"><span>Téléphone</span><input type="tel" maxLength={40} value={text("phone")} onChange={(e) => set("phone", e.target.value)} /></label>
        <label className="form-field"><span>E-mail</span><input type="email" maxLength={160} value={text("email")} onChange={(e) => set("email", e.target.value)} /></label>
      </div>
      <label className="form-field"><span>Adresse</span><textarea rows={2} maxLength={1000} value={text("address")} onChange={(e) => set("address", e.target.value)} /></label>
      <div className="form-grid">
        <label className="form-field"><span>Conditions tarifaires</span><textarea rows={2} maxLength={1000} value={text("pricing_terms")} onChange={(e) => set("pricing_terms", e.target.value)} /></label>
        <label className="form-field"><span>Conditions de paiement</span><textarea rows={2} maxLength={1000} value={text("payment_terms")} onChange={(e) => set("payment_terms", e.target.value)} /></label>
      </div>
      <label className="form-field"><span>Délais et conditions de livraison</span><textarea rows={2} maxLength={1000} value={text("delivery_terms")} onChange={(e) => set("delivery_terms", e.target.value)} /></label>
      <label className="form-field"><span>Retours, litiges et notes internes</span><textarea rows={3} maxLength={3000} value={text("notes")} onChange={(e) => set("notes", e.target.value)} /></label>
      <CheckField name="active" label="Fournisseur actif" checked={form["active"] !== false} onChange={(value) => set("active", value)} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={parts.busy}>Enregistrer le fournisseur</button></div>
    </form>
  </Modal>;
}

export function PartForm({ row, close }: { row: Part | null; close: () => void }) {
  const parts = useParts();
  const [form, setForm] = useState<PartPayload>(row ? { ...row } : {
    sku: "", name: "", category: "Freinage", oem_reference: "", aftermarket_reference: "", supplier_id: parts.suppliers[0]?.id ?? "",
    location: "", purchase_price: 0, sale_method: "manual", coefficient: 1.6, margin_rate: 30, sale_price: 0,
    vat_rate: 20, stock_min: 0, stock_max: 0, delivery_days: 2, active: true,
  });
  const set = (key: string, value: string | number | boolean) => setForm((current) => ({ ...current, [key]: value }));
  const text = (key: string) => typeof form[key] === "string" ? String(form[key]) : "";
  const number = (key: string) => Number(form[key] ?? 0);
  const preview: Part = {
    id: row?.id ?? "preview", sku: text("sku"), name: text("name"), category: text("category"),
    oem_reference: text("oem_reference"), aftermarket_reference: text("aftermarket_reference"), supplier_id: text("supplier_id") || null,
    location: text("location"), purchase_price: number("purchase_price"), sale_method: (text("sale_method") || "manual") as SaleMethod,
    coefficient: number("coefficient"), margin_rate: number("margin_rate"), sale_price: number("sale_price"), vat_rate: number("vat_rate"),
    stock_min: number("stock_min"), stock_max: number("stock_max"), delivery_days: number("delivery_days"), active: true,
    created_at: row?.created_at ?? "", updated_at: "",
  };
  const sale = partSalePrice(preview, []);
  const margins = partMargins(preview.purchase_price, sale);
  return <Modal title={row ? `Modifier ${row.name}` : "Nouvelle pièce au catalogue"} description="Le prix calculé est une proposition ; chaque commande et chaque devis conserve le montant saisi." close={close} wide>
    <form onSubmit={async (e) => { e.preventDefault(); try { await parts.act("part_save", row?.id ?? null, { ...form, sale_price: sale }); close(); } catch { /* erreur affichée */ } }}>
      <div className="form-grid">
        <label className="form-field"><span>Référence interne *</span><input required maxLength={120} value={text("sku")} onChange={(e) => set("sku", e.target.value)} /></label>
        <label className="form-field"><span>Désignation *</span><input required maxLength={200} value={text("name")} onChange={(e) => set("name", e.target.value)} /></label>
        <label className="form-field"><span>Catégorie</span><input maxLength={100} value={text("category")} onChange={(e) => set("category", e.target.value)} /></label>
        <label className="form-field"><span>Fournisseur habituel</span><select value={text("supplier_id")} onChange={(e) => set("supplier_id", e.target.value)}><option value="">Non défini</option>{parts.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="form-field"><span>Référence OEM</span><input maxLength={120} value={text("oem_reference")} onChange={(e) => set("oem_reference", e.target.value)} /></label>
        <label className="form-field"><span>Référence équipementier</span><input maxLength={120} value={text("aftermarket_reference")} onChange={(e) => set("aftermarket_reference", e.target.value)} /></label>
        <label className="form-field"><span>Emplacement</span><input maxLength={120} value={text("location")} onChange={(e) => set("location", e.target.value)} placeholder="Ex. A-01" /></label>
        <label className="form-field"><span>Délai indicatif (jours)</span><input type="number" min={0} max={365} value={number("delivery_days")} onChange={(e) => set("delivery_days", Number(e.target.value))} /></label>
      </div>
      <div className="form-section-title">Stock et prix</div>
      <div className="form-grid">
        <label className="form-field"><span>Stock minimum</span><input type="number" min={0} step="0.001" value={number("stock_min")} onChange={(e) => set("stock_min", Number(e.target.value))} /></label>
        <label className="form-field"><span>Stock maximum</span><input type="number" min={0} step="0.001" value={number("stock_max")} onChange={(e) => set("stock_max", Number(e.target.value))} /></label>
        <label className="form-field"><span>Prix d’achat HT</span><input type="number" min={0} step="0.01" required value={number("purchase_price")} onChange={(e) => set("purchase_price", Number(e.target.value))} /></label>
        <label className="form-field"><span>TVA %</span><input type="number" min={0} max={100} step="0.1" value={number("vat_rate")} onChange={(e) => set("vat_rate", Number(e.target.value))} /></label>
        <label className="form-field"><span>Méthode de prix de vente</span><select value={text("sale_method")} onChange={(e) => set("sale_method", e.target.value)}><option value="manual">Prix manuel</option><option value="coefficient">Coefficient multiplicateur</option><option value="margin">Taux de marque cible</option></select></label>
        {text("sale_method") === "manual" ? <label className="form-field"><span>Prix de vente HT</span><input type="number" min={0} step="0.01" value={number("sale_price")} onChange={(e) => set("sale_price", Number(e.target.value))} /></label>
          : text("sale_method") === "coefficient" ? <label className="form-field"><span>Coefficient</span><input type="number" min={0.001} step="0.001" value={number("coefficient")} onChange={(e) => set("coefficient", Number(e.target.value))} /></label>
          : <label className="form-field"><span>Taux de marque cible %</span><input type="number" min={0} max={99.99} step="0.01" value={number("margin_rate")} onChange={(e) => set("margin_rate", Number(e.target.value))} /></label>}
      </div>
      <div className="price-preview"><span>Vente proposée <b>{eur(sale)}</b></span><span>Marge <b>{eur(margins.amount)}</b></span><span>Taux de marge <b>{margins.margin_rate === null ? "—" : `${margins.margin_rate} %`}</b></span><span>Taux de marque <b>{margins.markup_rate === null ? "—" : `${margins.markup_rate} %`}</b></span></div>
      <CheckField name="active" label="Pièce active au catalogue" checked={form["active"] !== false} onChange={(value) => set("active", value)} />
      <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={parts.busy}>Enregistrer la pièce</button></div>
    </form>
  </Modal>;
}

export function PriceRuleForm({ close }: { close: () => void }) {
  const parts = useParts();
  const [form, setForm] = useState<PartPayload>({ label: "", category: "", supplier_id: "", audience: "", method: "coefficient", value: 1.6, effective_from: dayKey(), active: true });
  const set = (key: string, value: string | number) => setForm((current) => ({ ...current, [key]: value }));
  const text = (key: string) => String(form[key] ?? "");
  return <Modal title="Nouvelle règle de prix" description="Une règle peut viser une catégorie, un fournisseur, un type de client ou leur combinaison. Les anciennes règles restent historisées." close={close}>
    <form onSubmit={async (e) => { e.preventDefault(); try { await parts.act("price_rule_save", null, form); close(); } catch { /* erreur affichée */ } }}>
      <label className="form-field"><span>Nom de la règle *</span><input required maxLength={160} value={text("label")} onChange={(e) => set("label", e.target.value)} /></label>
      <div className="form-grid">
        <label className="form-field"><span>Catégorie de pièces</span><input value={text("category")} onChange={(e) => set("category", e.target.value)} placeholder="Toutes si vide" /></label>
        <label className="form-field"><span>Fournisseur</span><select value={text("supplier_id")} onChange={(e) => set("supplier_id", e.target.value)}><option value="">Tous</option>{parts.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="form-field"><span>Type de client</span><select value={text("audience")} onChange={(e) => set("audience", e.target.value)}>{partAudiences.map((a) => <option key={a} value={a}>{a || "Tous"}</option>)}</select></label>
        <label className="form-field"><span>Date d’entrée en vigueur</span><input type="date" required value={text("effective_from")} onChange={(e) => set("effective_from", e.target.value)} /></label>
        <label className="form-field"><span>Méthode</span><select value={text("method")} onChange={(e) => { const method = e.target.value; setForm((current) => ({ ...current, method, value: method === "margin" ? 30 : 1.6 })); }}><option value="coefficient">Coefficient</option><option value="margin">Taux de marque</option></select></label>
        <label className="form-field"><span>{text("method") === "margin" ? "Taux de marque %" : "Coefficient"}</span><input type="number" min={0.001} max={text("method") === "margin" ? 99.99 : 1000} step="0.001" required value={Number(form["value"])} onChange={(e) => set("value", Number(e.target.value))} /></label>
      </div>
      <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={parts.busy}>Ajouter la règle</button></div>
    </form>
  </Modal>;
}

export function PartRequestForm({ taskId, close }: { taskId?: string | undefined; close: () => void }) {
  const w = useWorkshop();
  const parts = useParts();
  const availableTasks = w.data.tasks.filter((task) => {
    const c = w.data.cases.find((item) => item.id === task.case_id);
    return c && !c.returned_at && task.status !== "Terminée" && (DEMO_BUILD || isSupervisor(w.role) || task.assignee_id === w.user?.id);
  });
  const [form, setForm] = useState<PartPayload>({ task_id: taskId ?? availableTasks[0]?.id ?? "", part_id: "", designation: "", oem_reference: "", aftermarket_reference: "", quantity: 1, comment: "", urgent: false, blocking: false });
  const [photo, setPhoto] = useState<File | null>(null);
  const set = (key: string, value: string | number | boolean) => setForm((current) => ({ ...current, [key]: value }));
  const text = (key: string) => String(form[key] ?? "");
  const choosePart = (id: string) => {
    const part = parts.catalog.find((item) => item.id === id);
    setForm((current) => ({ ...current, part_id: id, designation: part?.name ?? text("designation"), oem_reference: part?.oem_reference ?? "", aftermarket_reference: part?.aftermarket_reference ?? "" }));
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    let photoPath = "";
    try {
      if (photo) {
        if (photo.size > 10 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(photo.type)) throw Error("Photo JPG, PNG ou WebP de 10 Mo maximum");
        if (DEMO_BUILD) photoPath = `Démonstration : ${photo.name}`;
        else {
          const task = w.data.tasks.find((t) => t.id === text("task_id"));
          if (!task) throw Error("Intervention introuvable");
          photoPath = `${task.case_id}/pieces/${Date.now()}-${fileName(photo.name)}`;
          const uploaded = await supabase.storage.from("dossiers").upload(photoPath, photo);
          if (uploaded.error) throw uploaded.error;
        }
      }
      await parts.act("request_save", null, { ...form, photo_path: photoPath });
      close();
    } catch (error) {
      if (error instanceof Error && !parts.busy && /Photo JPG/.test(error.message)) toast.error(error.message);
    }
  }
  return <Modal title="Demander une pièce" description="La demande est transmise au responsable pour validation. Une pièce bloquante place l’intervention en attente." close={close} wide>
    <form onSubmit={submit}>
      <label className="form-field"><span>Intervention et véhicule *</span><select required value={text("task_id")} onChange={(e) => set("task_id", e.target.value)}><option value="">Choisir une intervention</option>{availableTasks.map((task) => { const c = w.data.cases.find((item) => item.id === task.case_id); return <option key={task.id} value={task.id}>{c?.plate} · {c?.brand} {c?.model} · {task.title}</option>; })}</select></label>
      <label className="form-field"><span>Pièce du catalogue (facultatif)</span><select value={text("part_id")} onChange={(e) => choosePart(e.target.value)}><option value="">Saisie libre</option>{parts.catalog.filter((p) => p.active).map((part) => <option key={part.id} value={part.id}>{part.sku} · {part.name} · disponible {quantity(part.available)}</option>)}</select></label>
      <label className="form-field"><span>Désignation de la pièce *</span><input required maxLength={200} value={text("designation")} onChange={(e) => set("designation", e.target.value)} /></label>
      <div className="form-grid">
        <label className="form-field"><span>Référence OEM</span><input maxLength={120} value={text("oem_reference")} onChange={(e) => set("oem_reference", e.target.value)} /></label>
        <label className="form-field"><span>Référence équipementier</span><input maxLength={120} value={text("aftermarket_reference")} onChange={(e) => set("aftermarket_reference", e.target.value)} /></label>
        <label className="form-field"><span>Quantité *</span><input type="number" min={0.001} step="0.001" required value={Number(form["quantity"])} onChange={(e) => set("quantity", Number(e.target.value))} /></label>
        <label className="form-field"><span>Photo facultative</span><input type="file" aria-label="Photo de la pièce" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} /></label>
      </div>
      <label className="form-field"><span>Commentaire</span><textarea rows={3} maxLength={3000} value={text("comment")} onChange={(e) => set("comment", e.target.value)} /></label>
      <div className="form-grid"><CheckField name="urgent" label="Demande urgente" checked={form["urgent"] === true} onChange={(value) => set("urgent", value)} /><CheckField name="blocking" label="Cette pièce bloque les travaux" checked={form["blocking"] === true} onChange={(value) => set("blocking", value)} /></div>
      <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={parts.busy || !availableTasks.length}><PackagePlus size={16} /> Envoyer pour validation</button></div>
    </form>
  </Modal>;
}

type DraftLine = { request_id: string; part_id: string; description: string; reference: string; quantity: number; unit_price: number; sale_price: number; discount_rate: number };
/** Demande hors catalogue : référence existante, ou nouvelle référence créée sans quitter le dossier. La commande s’ouvre ensuite. */
export function LinkPartForm({ request, close, done }: { request: PartRequest; close: () => void; done: (request: PartRequest) => void }) {
  const parts = useParts();
  const active = parts.parts.filter((p) => p.active);
  const words = request.designation.toLowerCase().split(/\s+/).filter((x) => x.length > 3);
  const likely = (p: Part) => words.some((x) => p.name.toLowerCase().includes(x)) || [p.oem_reference, p.aftermarket_reference].some((x) => x && (x === request.oem_reference || x === request.aftermarket_reference));
  const sorted = [...active].sort((a, b) => Number(likely(b)) - Number(likely(a)) || a.name.localeCompare(b.name, "fr"));
  const [mode, setMode] = useState<"nouvelle" | "existante">(active.some(likely) ? "existante" : "nouvelle");
  const [f, setF] = useState({ part_id: "", sku: request.aftermarket_reference || request.oem_reference, supplier_id: "", supplier_name: "", purchase_price: "", sale_price: "" });
  const set = (patch: Partial<typeof f>) => setF((old) => ({ ...old, ...patch }));
  const fresh = f.supplier_id === "nouveau";
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      const part_id = await parts.act("request_link", request.id, mode === "existante" ? { part_id: f.part_id } : {
        sku: f.sku, supplier_id: fresh ? "" : f.supplier_id, supplier_name: fresh ? f.supplier_name : "", purchase_price: Number(f.purchase_price) || 0, sale_price: Number(f.sale_price) || 0,
      });
      close();
      done({ ...request, part_id });
    } catch { /* erreur affichée */ }
  }
  return <Modal title={`Référence pour « ${request.designation} »`} description="La demande est hors catalogue. Associez-la à une référence fournisseur ; le bon de commande s’ouvre ensuite." close={close}>
    <form onSubmit={(e) => void submit(e)}>
      <div className="quote-actions" role="group" aria-label="Référence">
        <button type="button" aria-pressed={mode === "nouvelle"} className={`button small ${mode === "nouvelle" ? "primary" : "secondary"}`} onClick={() => setMode("nouvelle")}>Nouvelle référence</button>
        <button type="button" aria-pressed={mode === "existante"} className={`button small ${mode === "existante" ? "primary" : "secondary"}`} disabled={!active.length} onClick={() => setMode("existante")}>Déjà au catalogue</button>
      </div>
      {mode === "existante" ? <label className="form-field"><span>Pièce du catalogue *</span><select required value={f.part_id} onChange={(e) => set({ part_id: e.target.value })}><option value="">Choisir</option>{sorted.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label> : <>
        <div className="form-grid">
          <label className="form-field"><span>Référence fournisseur *</span><input required maxLength={120} value={f.sku} onChange={(e) => set({ sku: e.target.value })} /></label>
          <label className="form-field"><span>Fournisseur *</span><select required value={f.supplier_id} onChange={(e) => set({ supplier_id: e.target.value })}><option value="">Choisir</option>{parts.suppliers.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="nouveau">Nouveau fournisseur…</option></select></label>
          {fresh && <label className="form-field"><span>Nom du nouveau fournisseur *</span><input required maxLength={160} value={f.supplier_name} onChange={(e) => set({ supplier_name: e.target.value })} /></label>}
          <label className="form-field"><span>Prix d’achat HT</span><input type="number" min={0} step="0.01" value={f.purchase_price} onChange={(e) => set({ purchase_price: e.target.value })} /></label>
          <label className="form-field"><span>Prix de vente HT</span><input type="number" min={0} step="0.01" value={f.sale_price} onChange={(e) => set({ sale_price: e.target.value })} /></label>
        </div>
      </>}
      <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={parts.busy}>Associer et préparer la commande</button></div>
    </form>
  </Modal>;
}

export function OrderForm({ request, close }: { request?: PartRequest | undefined; close: () => void }) {
  const parts = useParts();
  const makeLine = (source?: PartRequest): DraftLine => {
    const part = parts.parts.find((p) => p.id === source?.part_id) ?? parts.parts[0];
    return {
      request_id: source?.id ?? "", part_id: source?.part_id ?? part?.id ?? "", description: source?.designation ?? part?.name ?? "",
      reference: source?.aftermarket_reference || source?.oem_reference || part?.aftermarket_reference || part?.oem_reference || part?.sku || "",
      quantity: source?.quantity ?? 1, unit_price: part?.purchase_price ?? 0,
      sale_price: part ? partSalePrice(part, parts.rules) : 0, discount_rate: 0,
    };
  };
  const [supplierId, setSupplierId] = useState(() => {
    const part = parts.parts.find((p) => p.id === request?.part_id);
    return part?.supplier_id ?? parts.suppliers[0]?.id ?? "";
  });
  const [lines, setLines] = useState<DraftLine[]>(() => [makeLine(request)]);
  const [deliveryFee, setDeliveryFee] = useState(0);
  const [expectedDate, setExpectedDate] = useState("");
  const [notes, setNotes] = useState("");
  const setLine = (index: number, patch: Partial<DraftLine>) => setLines((current) => current.map((line, i) => i === index ? { ...line, ...patch } : line));
  const choosePart = (index: number, partId: string) => {
    const part = parts.parts.find((p) => p.id === partId);
    if (!part) return;
    setLine(index, { part_id: partId, description: part.name, reference: part.aftermarket_reference || part.oem_reference || part.sku, unit_price: part.purchase_price, sale_price: partSalePrice(part, parts.rules) });
  };
  const total = lines.reduce((sum, line) => sum + line.quantity * line.unit_price * (1 - line.discount_rate / 100), 0) + deliveryFee;
  return <Modal title="Nouvelle commande fournisseur" description="La commande commence à l’état « À commander ». Les prix et remises saisis restent figés sur ce document." close={close} wide>
    <form onSubmit={async (e) => { e.preventDefault(); try { await parts.act("order_save", null, { supplier_id: supplierId, delivery_fee: deliveryFee, expected_date: expectedDate, notes, lines }); close(); } catch { /* erreur affichée */ } }}>
      {(!parts.suppliers.length || !parts.parts.length) && <div className="alert-box"><AlertTriangle size={18} /><div><b>Catalogue à compléter</b><p>Créez au moins un fournisseur et une pièce avant de commander.</p></div></div>}
      <div className="form-grid">
        <label className="form-field"><span>Fournisseur *</span><select required value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">Choisir</option>{parts.suppliers.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="form-field"><span>Livraison prévue</span><input type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} /></label>
      </div>
      <div className="form-section-title">Pièces commandées</div>
      {lines.map((line, index) => <div className="order-line-draft" key={index}>
        <div className="form-grid">
          <label className="form-field"><span>Pièce *</span><select required value={line.part_id} disabled={!!line.request_id} onChange={(e) => choosePart(index, e.target.value)}><option value="">Choisir</option>{parts.parts.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.sku} · {p.name}</option>)}</select></label>
        </div>
        <label className="form-field"><span>Désignation *</span><input required maxLength={200} value={line.description} onChange={(e) => setLine(index, { description: e.target.value })} /></label>
        <div className="order-line-numbers">
          <label className="form-field"><span>Référence</span><input value={line.reference} onChange={(e) => setLine(index, { reference: e.target.value })} /></label>
          <label className="form-field"><span>Quantité</span><input type="number" min={0.001} step="0.001" value={line.quantity} onChange={(e) => setLine(index, { quantity: Number(e.target.value) })} /></label>
          <label className="form-field"><span>Achat HT</span><input type="number" min={0} step="0.01" value={line.unit_price} onChange={(e) => setLine(index, { unit_price: Number(e.target.value) })} /></label>
          <label className="form-field"><span>Vente HT</span><input type="number" min={0} step="0.01" value={line.sale_price} onChange={(e) => setLine(index, { sale_price: Number(e.target.value) })} /></label>
          <label className="form-field"><span>Remise %</span><input type="number" min={0} max={100} step="0.01" value={line.discount_rate} onChange={(e) => setLine(index, { discount_rate: Number(e.target.value) })} /></label>
          <button type="button" className="icon-button" aria-label="Supprimer la pièce de la commande" disabled={lines.length === 1} onClick={() => setLines((current) => current.filter((_, i) => i !== index))}><Trash2 size={16} /></button>
        </div>
      </div>)}
      {!request && <button type="button" className="text-button" onClick={() => setLines((current) => [...current, makeLine()])}><Plus size={14} /> Ajouter une pièce</button>}
      <div className="form-grid"><label className="form-field"><span>Frais de livraison HT</span><input type="number" min={0} step="0.01" value={deliveryFee} onChange={(e) => setDeliveryFee(Number(e.target.value))} /></label><div className="order-draft-total">Total achat HT <b>{eur(total)}</b></div></div>
      <label className="form-field"><span>Notes de commande</span><textarea rows={2} maxLength={3000} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={parts.busy || !supplierId || !lines.length}>Créer le bon de commande</button></div>
    </form>
  </Modal>;
}

function PurchaseDocument({ label, path, setPath }: { label: string; path: string; setPath: (path: string) => void }) {
  const w = useWorkshop();
  const [busy, setBusy] = useState(false);
  async function upload(file: File | null) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024 || !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("PDF ou image de 10 Mo maximum");
      return;
    }
    setBusy(true);
    try {
      if (DEMO_BUILD) setPath(`Démonstration : ${file.name}`);
      else {
        const nextPath = `receptions/${Date.now()}-${fileName(file.name)}`;
        const r = await supabase.storage.from("achats").upload(nextPath, file);
        if (r.error) throw r.error;
        setPath(nextPath);
      }
      toast.success(DEMO_BUILD ? "Document fictif ajouté" : "Document privé ajouté");
    } catch { toast.error("Le document n’a pas pu être ajouté"); }
    finally { setBusy(false); }
  }
  return <label className="form-field"><span>{label}</span><span className="file-input-button"><FileUp size={15} /> {busy ? "Ajout en cours…" : path ? "Remplacer le document" : "Ajouter le document"}<input type="file" aria-label={label} accept="application/pdf,image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => void upload(e.target.files?.[0] ?? null)} /></span>{path && <small>{path}</small>}</label>;
}

export function ReceiptForm({ line, close }: { line: PurchaseOrderLine; close: () => void }) {
  const parts = useParts();
  const operationKey = useRef(crypto.randomUUID()).current;
  const remaining = line.quantity - line.received_quantity;
  const [form, setForm] = useState({ quantity: remaining, actual_unit_price: line.unit_price, reference_checked: false, quantity_checked: false, conforming: false, note: "" });
  const [deliveryNote, setDeliveryNote] = useState("");
  const [invoice, setInvoice] = useState("");
  const set = (key: string, value: number | boolean | string) => setForm((current) => ({ ...current, [key]: value }));
  return <Modal title={`Réceptionner ${line.description}`} description={`${quantity(remaining)} restant(s) sur ${quantity(line.quantity)} commandé(s). La réception met le stock à jour une seule fois.`} close={close}>
    <form onSubmit={async (e) => { e.preventDefault(); try { await parts.act("receipt_save", line.id, { ...form, delivery_note_path: deliveryNote, invoice_path: invoice, operation_key: operationKey }); close(); } catch { /* erreur affichée */ } }}>
      <div className="form-grid"><label className="form-field"><span>Quantité reçue *</span><input type="number" min={0.001} max={remaining} step="0.001" required value={form.quantity} onChange={(e) => set("quantity", Number(e.target.value))} /></label><label className="form-field"><span>Prix d’achat réel HT *</span><input type="number" min={0} step="0.01" required value={form.actual_unit_price} onChange={(e) => set("actual_unit_price", Number(e.target.value))} /></label></div>
      <CheckField name="reference_checked" label={`Référence contrôlée : ${line.reference || "non renseignée"}`} checked={form.reference_checked} onChange={(v) => set("reference_checked", v)} />
      <CheckField name="quantity_checked" label="Quantité contrôlée" checked={form.quantity_checked} onChange={(v) => set("quantity_checked", v)} />
      <CheckField name="conforming" label="Pièce conforme et en bon état" checked={form.conforming} onChange={(v) => set("conforming", v)} />
      <PurchaseDocument label="Bon de livraison" path={deliveryNote} setPath={setDeliveryNote} />
      <PurchaseDocument label="Facture fournisseur" path={invoice} setPath={setInvoice} />
      <label className="form-field"><span>Note de réception</span><textarea rows={2} maxLength={1000} value={form.note} onChange={(e) => set("note", e.target.value)} /></label>
      <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={parts.busy}><Check size={16} /> Valider la réception</button></div>
    </form>
  </Modal>;
}

export function ReturnForm({ line, close }: { line: PurchaseOrderLine; close: () => void }) {
  const parts = useParts();
  const operationKey = useRef(crypto.randomUUID()).current;
  const [quantityReturned, setQuantityReturned] = useState(line.received_quantity - line.returned_quantity);
  const [note, setNote] = useState("");
  return <Modal title={`Retourner ${line.description}`} description="Le retour diminue le stock physique. La commande passe à « Retournée » ; vous pourrez ensuite suivre l’avoir." close={close}>
    <form onSubmit={async (e) => { e.preventDefault(); try { await parts.act("return_save", line.id, { quantity: quantityReturned, note, operation_key: operationKey }); close(); } catch { /* erreur affichée */ } }}>
      <label className="form-field"><span>Quantité retournée</span><input type="number" min={0.001} max={line.received_quantity - line.returned_quantity} step="0.001" required value={quantityReturned} onChange={(e) => setQuantityReturned(Number(e.target.value))} /></label>
      <label className="form-field"><span>Motif et litige *</span><textarea required rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={parts.busy}>Enregistrer le retour</button></div>
    </form>
  </Modal>;
}

export function StockAdjustForm({ part, close }: { part: Part; close: () => void }) {
  const parts = useParts();
  const operationKey = useRef(crypto.randomUUID()).current;
  const [value, setValue] = useState(1);
  const [note, setNote] = useState("");
  return <Modal title={`Ajuster le stock · ${part.name}`} description="Utilisez une quantité positive pour une entrée ou négative pour une sortie. Le motif reste visible dans l’historique." close={close}>
    <form onSubmit={async (e) => { e.preventDefault(); try { await parts.act("stock_adjust", part.id, { quantity: value, note, operation_key: operationKey }); close(); } catch { /* erreur affichée */ } }}>
      <label className="form-field"><span>Variation de quantité</span><input type="number" step="0.001" required value={value} onChange={(e) => setValue(Number(e.target.value))} /></label>
      <label className="form-field"><span>Motif *</span><textarea required rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Inventaire, casse, correction contrôlée…" /></label>
      <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={parts.busy}><Upload size={16} /> Enregistrer l’ajustement</button></div>
    </form>
  </Modal>;
}
