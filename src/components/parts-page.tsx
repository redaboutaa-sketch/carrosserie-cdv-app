import { isAdmin, isOffice } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { useEffect, useState, type ReactNode } from "react";
import { ClientOnly, getRouteApi } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  AlertTriangle, ArrowDownToLine, ArrowRight, Check, ChevronLeft, ChevronRight, Download,
  FileClock, History, Package, PackageCheck, PackagePlus, Pencil, Plus, RotateCcw,
  Scale, Search, ShoppingCart, SlidersHorizontal, Truck, Warehouse, X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { WorkshopShell } from "./workshop-shell";
import { useWorkshop } from "./workshop-provider";
import { useParts } from "./parts-provider";
import { useQuotes } from "./quotes-provider";
import { Modal } from "./workshop-dialogs";
import { Plate } from "./workshop-shared";
import { PlanForm } from "./plan-form";
import {
  LinkPartForm, OrderForm, PartForm, PartRequestForm, PriceRuleForm, ReceiptForm, ReturnForm,
  StockAdjustForm, SupplierForm,
} from "./parts-forms";
import { downloadPurchaseOrder } from "@/lib/parts-pdf";
import {
  compareSuppliers, dayKey, effectiveOrderStatus, eur, orderStatuses, orderTotals,
  partMargins, partSalePrice, quantity, requestStatuses, stockRows,
  type OrderStatus, type Part, type PartRequest, type PartsData, type PurchaseOrder,
  type PurchaseOrderLine, type StockMovement, type Supplier,
} from "@/lib/parts";
import type { Task } from "@/lib/workshop";

const route = getRouteApi("/pieces");
const PAGE_SIZE = 15;
const tabs = [
  ["demandes", "Demandes"], ["commandes", "Commandes"], ["receptions", "Réceptions"],
  ["stock", "Stock"], ["fournisseurs", "Fournisseurs"], ["retours", "Retours et avoirs"], ["historique", "Historique"],
] as const;
type Tab = (typeof tabs)[number][0];
type OrderRow = PurchaseOrder & { lines: PurchaseOrderLine[] };
type ReceiptRow = PurchaseOrderLine & { order: { number: string; status: OrderStatus; supplier_id: string; expected_date: string | null } | null };
type MovementRow = StockMovement & { part: { sku: string; name: string } | null };
type ListResult = {
  requests: PartRequest[];
  orders: OrderRow[];
  receipts: ReceiptRow[];
  parts: Part[];
  suppliers: Supplier[];
  movements: MovementRow[];
  total: number;
};
const emptyList: ListResult = { requests: [], orders: [], receipts: [], parts: [], suppliers: [], movements: [], total: 0 };
const safeTerm = (term: string) => term.replace(/["\\%,().]/g, " ").trim();
const day = (value: string | null) => value ? new Date(value).toLocaleDateString("fr-FR") : "—";
const dateTime = (value: string) => new Date(value).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

function PartStatus({ status }: { status: string }) {
  const kind = ["Reçue", "Réceptionnée", "Utilisée", "Validée", "Avoir reçu"].includes(status) ? "success"
    : ["Refusée", "Annulée", "En retard", "Retournée"].includes(status) ? "warning"
    : ["En validation", "À commander", "Avoir en attente", "Partiellement reçue", "Partiellement réceptionnée"].includes(status) ? "neutral" : "active";
  return <span className={`badge ${kind}`}>{status}</span>;
}

function usePartsList(tab: Tab, term: string, status: string, page: number) {
  const w = useWorkshop();
  const p = useParts();
  const from = (page - 1) * PAGE_SIZE;
  const q = useQuery({
    queryKey: ["parts", "list", w.user?.id, w.role, tab, term, status, page],
    enabled: !DEMO_BUILD && !!w.user && p.allowed,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }): Promise<ListResult> => {
      const safe = safeTerm(term);
      if (tab === "demandes") {
        let query = supabase.from("part_requests").select("*", { count: "exact" });
        if (status) query = query.eq("status", status);
        if (safe) query = query.or(["designation", "oem_reference", "aftermarket_reference"].map((c) => `${c}.ilike."%${safe}%"`).join(","));
        const r = await query.order("created_at", { ascending: false }).order("id").range(from, from + PAGE_SIZE - 1).abortSignal(signal);
        if (r.error) throw r.error;
        return { ...emptyList, requests: (r.data ?? []) as PartRequest[], total: r.count ?? 0 };
      }
      if (tab === "commandes" || tab === "retours") {
        let query = supabase.from("purchase_orders").select("*, purchase_order_lines(*)", { count: "exact" });
        if (tab === "retours") query = query.in("status", ["Retournée", "Avoir en attente", "Avoir reçu"]);
        else if (status) query = query.eq("status", status as OrderStatus);
        if (safe) query = query.ilike("number", `%${safe}%`);
        const r = await query.order("created_at", { ascending: false }).order("id").range(from, from + PAGE_SIZE - 1).abortSignal(signal);
        if (r.error) throw r.error;
        const orders = (r.data ?? []).map((row) => ({ ...(row as unknown as PurchaseOrder), lines: (row.purchase_order_lines ?? []) as unknown as PurchaseOrderLine[] }));
        return { ...emptyList, orders, total: r.count ?? 0 };
      }
      if (tab === "receptions") {
        let query = supabase.from("purchase_order_lines").select("*, purchase_orders!inner(number,status,supplier_id,expected_date)", { count: "exact" })
          .in("purchase_orders.status", ["Commandée", "Expédiée", "Partiellement réceptionnée", "Réceptionnée", "En retard", "Retournée", "Avoir en attente", "Avoir reçu"]);
        if (safe) query = query.or(`description.ilike."%${safe}%",reference.ilike."%${safe}%"`);
        const r = await query.order("created_at", { ascending: false }).order("id").range(from, from + PAGE_SIZE - 1).abortSignal(signal);
        if (r.error) throw r.error;
        const receipts = (r.data ?? []).map((row) => ({ ...(row as unknown as PurchaseOrderLine), order: row.purchase_orders as ReceiptRow["order"] }));
        return { ...emptyList, receipts, total: r.count ?? 0 };
      }
      if (tab === "stock") {
        let alertIds: string[] | null = null;
        if (status === "alerte") {
          const alerts = await supabase.from("part_stock").select("part_id").eq("low_stock", true).abortSignal(signal);
          if (alerts.error) throw alerts.error;
          alertIds = (alerts.data ?? []).flatMap((row) => row.part_id ? [row.part_id] : []);
          if (!alertIds.length) return { ...emptyList, total: 0 };
        }
        let query = supabase.from("parts").select("*", { count: "exact" });
        if (alertIds) query = query.in("id", alertIds);
        if (safe) query = query.or(["sku", "name", "oem_reference", "aftermarket_reference"].map((c) => `${c}.ilike."%${safe}%"`).join(","));
        const r = await query.order("sku").order("id").range(from, from + PAGE_SIZE - 1).abortSignal(signal);
        if (r.error) throw r.error;
        const parts = (r.data ?? []) as Part[];
        let stock: { part_id: string; on_hand: number; reserved: number; ordered: number }[] = [];
        if (parts.length) {
          const s = await supabase.from("part_stock").select("*").in("part_id", parts.map((part) => part.id)).abortSignal(signal);
          if (s.error) throw s.error;
          stock = (s.data ?? []) as unknown as { part_id: string; on_hand: number; reserved: number; ordered: number }[];
        }
        const withStock = parts.map((part) => ({ ...part, location: part.location, stock_min: part.stock_min, stock_max: part.stock_max, purchase_price: part.purchase_price, stock: stock.find((s) => s.part_id === part.id) }));
        return { ...emptyList, parts: withStock, total: r.count ?? 0 };
      }
      if (tab === "fournisseurs") {
        let query = supabase.from("suppliers").select("*", { count: "exact" });
        if (safe) query = query.or(["name", "contact_name", "email"].map((c) => `${c}.ilike."%${safe}%"`).join(","));
        const r = await query.order("name").range(from, from + PAGE_SIZE - 1).abortSignal(signal);
        if (r.error) throw r.error;
        return { ...emptyList, suppliers: (r.data ?? []) as Supplier[], total: r.count ?? 0 };
      }
      let query = supabase.from("stock_movements").select("*, parts(sku,name)", { count: "exact" });
      if (status) query = query.eq("kind", status);
      if (safe) query = query.ilike("note", `%${safe}%`);
      const r = await query.order("created_at", { ascending: false }).order("id").range(from, from + PAGE_SIZE - 1).abortSignal(signal);
      if (r.error) throw r.error;
      const movements = (r.data ?? []).map((row) => ({ ...(row as unknown as StockMovement), part: row.parts as MovementRow["part"] }));
      return { ...emptyList, movements, total: r.count ?? 0 };
    },
  });

  if (DEMO_BUILD) {
    const d = p.demoData;
    const match = (...values: string[]) => values.join(" ").toLocaleLowerCase("fr-FR").includes(term.toLocaleLowerCase("fr-FR"));
    if (tab === "demandes") {
      const rows = d.requests.filter((r) => (!status || r.status === status) && match(r.designation, r.oem_reference, r.aftermarket_reference));
      return { data: { ...emptyList, requests: rows.slice(from, from + PAGE_SIZE), total: rows.length }, loading: false, error: false, refetch: q.refetch };
    }
    if (tab === "commandes" || tab === "retours") {
      const rows: OrderRow[] = d.orders.map((o) => ({ ...o, lines: d.lines.filter((l) => l.order_id === o.id) }))
        .filter((o) => (tab === "retours" ? ["Retournée", "Avoir en attente", "Avoir reçu"].includes(o.status) : !status || o.status === status) && match(o.number));
      return { data: { ...emptyList, orders: rows.slice(from, from + PAGE_SIZE), total: rows.length }, loading: false, error: false, refetch: q.refetch };
    }
    if (tab === "receptions") {
      const rows: ReceiptRow[] = d.lines.filter((l) => match(l.description, l.reference)).map((l) => {
        const order = d.orders.find((o) => o.id === l.order_id)!;
        return { ...l, order: { number: order.number, status: order.status, supplier_id: order.supplier_id, expected_date: order.expected_date } };
      });
      return { data: { ...emptyList, receipts: rows.slice(from, from + PAGE_SIZE), total: rows.length }, loading: false, error: false, refetch: q.refetch };
    }
    if (tab === "stock") {
      const stock = stockRows(d.parts, d.movements, d.orders, d.lines);
      const rows = d.parts.filter((part) => (!status || (status === "alerte" && (stock[part.id]?.available ?? 0) <= part.stock_min)) && match(part.sku, part.name, part.oem_reference, part.aftermarket_reference));
      return { data: { ...emptyList, parts: rows.slice(from, from + PAGE_SIZE), total: rows.length }, loading: false, error: false, refetch: q.refetch };
    }
    if (tab === "fournisseurs") {
      const rows = d.suppliers.filter((s) => match(s.name, s.contact_name, s.email));
      return { data: { ...emptyList, suppliers: rows.slice(from, from + PAGE_SIZE), total: rows.length }, loading: false, error: false, refetch: q.refetch };
    }
    const rows: MovementRow[] = d.movements.filter((m) => (!status || m.kind === status) && match(m.note)).map((m) => {
      const part = d.parts.find((part) => part.id === m.part_id);
      return { ...m, part: part ? { sku: part.sku, name: part.name } : null };
    });
    return { data: { ...emptyList, movements: rows.slice(from, from + PAGE_SIZE), total: rows.length }, loading: false, error: false, refetch: q.refetch };
  }
  return { data: q.data ?? emptyList, loading: q.isLoading || p.loading, error: q.isError || p.error, refetch: q.refetch };
}

function PrivateFile({ path, label }: { path: string; label: string }) {
  const w = useWorkshop();
  if (!path) return null;
  if (DEMO_BUILD || path.startsWith("Démonstration")) return <span className="table-subtext">{path}</span>;
  const bucket = path.startsWith("receptions/") ? "achats" : "dossiers";
  return <button type="button" className="text-button" onClick={async () => {
    const r = await supabase.storage.from(bucket).createSignedUrl(path, 60);
    if (r.error || !r.data?.signedUrl) toast.error("Le document privé est inaccessible");
    else window.open(r.data.signedUrl, "_blank", "noopener,noreferrer");
  }}><FileClock size={13} /> {label}</button>;
}

function Pagination({ page, total, change }: { page: number; total: number; change: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages <= 1) return <div className="table-footer"><span>{total} élément{total > 1 ? "s" : ""}</span></div>;
  return <div className="table-footer"><span>{fromLabel(page, total)}–{Math.min(page * PAGE_SIZE, total)} sur {total}</span><div><button className="pagination-button" aria-label="Page précédente" disabled={page <= 1} onClick={() => change(page - 1)}><ChevronLeft size={14} /></button><span className="current-page">{page}</span><button className="pagination-button" aria-label="Page suivante" disabled={page >= pages} onClick={() => change(page + 1)}><ChevronRight size={14} /></button></div></div>;
}
const fromLabel = (page: number, total: number) => total ? (page - 1) * PAGE_SIZE + 1 : 0;

export function PartsPage() {
  const w = useWorkshop();
  const p = useParts();
  const quotes = useQuotes();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const technician = !DEMO_BUILD && !isOffice(w.role);
  const tab: Tab = technician ? "demandes" : (tabs.some(([key]) => key === search.tab) ? search.tab as Tab : "demandes");
  const term = search.q ?? "";
  const status = search.status ?? "";
  const page = Math.max(1, Math.floor(search.page ?? 1));
  const list = usePartsList(tab, term, status, page);
  const [requestOpen, setRequestOpen] = useState(search.new === 1);
  useEffect(() => {
    if (search.new === 1) setRequestOpen(true);
  }, [search.new, search.task]);
  const [supplierEditor, setSupplierEditor] = useState<Supplier | "new" | null>(null);
  const [partEditor, setPartEditor] = useState<Part | "new" | null>(null);
  const [ruleOpen, setRuleOpen] = useState(false);
  const [orderRequest, setOrderRequest] = useState<PartRequest | "new" | null>(null);
  const [linkRequest, setLinkRequest] = useState<PartRequest | null>(null);
  const [receiptLine, setReceiptLine] = useState<PurchaseOrderLine | null>(null);
  const [returnLine, setReturnLine] = useState<PurchaseOrderLine | null>(null);
  const [adjustPart, setAdjustPart] = useState<Part | null>(null);
  const [comparePart, setComparePart] = useState<Part | null>(null);
  const [compareReference, setCompareReference] = useState("");
  const [planTask, setPlanTask] = useState<Task | null>(null);
  const go = (next: { tab?: string; q?: string; status?: string; page?: number }) => void navigate({ to: ".", search: (prev) => ({ ...prev, ...next }) });
  const changeTab = (next: Tab) => go({ tab: next, q: "", status: "", page: 1 });
  const taskFor = (request: PartRequest) => w.data.tasks.find((task) => task.id === request.task_id);
  const caseFor = (request: PartRequest) => w.data.cases.find((c) => c.id === taskFor(request)?.case_id);
  const supplierFor = (id: string) => p.suppliers.find((s) => s.id === id);
  const partFor = (id: string | null) => p.parts.find((part) => part.id === id);
  const stock = stockRows(p.parts, DEMO_BUILD ? p.demoData.movements : [], DEMO_BUILD ? p.demoData.orders : [], DEMO_BUILD ? p.demoData.lines : []);
  const allStock = DEMO_BUILD ? stock : Object.fromEntries(p.catalog.map((item) => [item.id, { part_id: item.id, on_hand: item.on_hand, reserved: item.reserved, available: item.available, ordered: 0, value: 0 }]));
  // Compteurs sur l’ensemble des demandes et commandes, pas seulement sur la page affichée.
  const totals = useQuery({
    queryKey: ["parts", "totaux", w.user?.id],
    enabled: !DEMO_BUILD && !technician && p.allowed,
    queryFn: async () => {
      const [waiting, late] = await Promise.all([
        supabase.from("part_requests").select("id", { count: "exact", head: true }).eq("status", "En validation"),
        supabase.from("purchase_orders").select("id", { count: "exact", head: true }).in("status", ["Commandée", "Expédiée", "Partiellement réceptionnée"]).lt("expected_date", dayKey()),
      ]);
      if (waiting.error ?? late.error) throw waiting.error ?? late.error;
      return { waiting: waiting.count ?? 0, late: late.count ?? 0 };
    },
  });
  const lowStock = p.parts.filter((part) => part.stock_min > 0 && (allStock[part.id]?.available ?? 0) <= part.stock_min).length;

  async function requestAction(request: PartRequest, action: string) {
    try { await p.act("request_action", request.id, { action, operation_key: crypto.randomUUID() }); } catch { /* erreur affichée */ }
  }
  async function updateOrder(order: PurchaseOrder, next: string) {
    try { await p.act("order_status", order.id, { status: next, expected_date: order.expected_date ?? "" }); } catch { /* erreur affichée */ }
  }
  async function pdf(order: OrderRow) {
    const supplier = supplierFor(order.supplier_id);
    if (!supplier) {
      toast.error("Fournisseur introuvable");
      return;
    }
    await downloadPurchaseOrder(order, order.lines, supplier, quotes.company);
  }

  const newButton = tab === "demandes" ? <button className="button primary" onClick={() => setRequestOpen(true)}><PackagePlus size={16} /> Demander une pièce</button>
    : tab === "commandes" ? <button className="button primary" onClick={() => setOrderRequest("new")}><ShoppingCart size={16} /> Nouvelle commande</button>
    : tab === "stock" ? <button className="button primary" onClick={() => setPartEditor("new")}><Plus size={16} /> Nouvelle pièce</button>
    : tab === "fournisseurs" ? <button className="button primary" onClick={() => setSupplierEditor("new")}><Plus size={16} /> Nouveau fournisseur</button> : null;

  return <WorkshopShell>
    <div className="page-heading"><div><div className="eyebrow">APPROVISIONNEMENT DE L’ATELIER</div><h1>{technician ? "Mes demandes de pièces" : "Pièces et fournisseurs"}</h1><p>{technician ? "Demandez une pièce depuis votre intervention et suivez sa validation, sans accès aux prix d’achat." : "De la demande du salarié à la consommation sur le dossier, sans double comptabilisation."}</p></div>{newButton}</div>
    {DEMO_BUILD && <div className="demo-notice"><Package size={16} /><span>Fournisseurs, prix et références entièrement fictifs. Aucune commande réelle ni notification client.</span></div>}
    {!technician && <div className="parts-stats"><div className="stat-card"><span>Demandes à valider</span><b>{DEMO_BUILD ? p.demoData.requests.filter((r) => r.status === "En validation").length : (totals.data?.waiting ?? "—")}</b></div><div className="stat-card"><span>Alertes de stock</span><b className={lowStock ? "warning-text" : ""}>{lowStock}</b></div><div className="stat-card"><span>Commandes en retard</span><b>{DEMO_BUILD ? p.demoData.orders.filter((o) => effectiveOrderStatus(o) === "En retard").length : (totals.data?.late ?? "—")}</b></div></div>}
    {!technician && <div className="quote-tabs parts-tabs" role="tablist" aria-label="Rubriques pièces et fournisseurs">{tabs.map(([key, label]) => <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? "selected" : ""} onClick={() => changeTab(key)}>{label}</button>)}</div>}
    <section className="vehicles-panel parts-panel">
      <div className="table-toolbar"><label className="search-box"><Search size={15} /><ClientOnly fallback={<span className="search-placeholder">Référence, désignation, numéro…</span>}><input aria-label="Rechercher dans les pièces et fournisseurs" value={term} onChange={(e) => go({ q: e.target.value, page: 1 })} placeholder="Référence, désignation, numéro…" /></ClientOnly></label><div className="filter-controls">
        {tab === "demandes" && <select aria-label="Filtrer les demandes par statut" value={status} onChange={(e) => go({ status: e.target.value, page: 1 })}><option value="">Tous les statuts</option>{requestStatuses.map((s) => <option key={s}>{s}</option>)}</select>}
        {tab === "commandes" && <select aria-label="Filtrer les commandes par statut" value={status} onChange={(e) => go({ status: e.target.value, page: 1 })}><option value="">Tous les statuts</option>{orderStatuses.map((s) => <option key={s}>{s}</option>)}</select>}
        {tab === "stock" && <select aria-label="Filtrer le stock" value={status} onChange={(e) => go({ status: e.target.value, page: 1 })}><option value="">Tout le stock</option><option value="alerte">Stock minimum atteint</option></select>}
        {tab === "historique" && <select aria-label="Filtrer les mouvements" value={status} onChange={(e) => go({ status: e.target.value, page: 1 })}><option value="">Tous les mouvements</option>{["reception", "reservation", "release", "consumption", "return", "adjustment"].map((s) => <option key={s} value={s}>{movementLabels[s]}</option>)}</select>}
      </div></div>
      {list.error ? <div className="empty-state"><AlertTriangle size={30} /><h2>Chargement impossible</h2><p>Les données n’ont pas pu être lues. Aucune modification n’a été effectuée.</p><button className="button secondary" onClick={() => { p.retry(); void list.refetch(); }}>Réessayer</button></div>
        : list.loading ? <div className="empty-small">Chargement des données…</div>
        : <>
          {tab === "demandes" && <Requests list={list.data.requests} technician={technician} taskFor={taskFor} caseFor={caseFor} partFor={partFor} stock={allStock} requestAction={requestAction} order={(request) => setOrderRequest(request)} plan={(task) => setPlanTask(task)} link={setLinkRequest} />}
          {(tab === "commandes" || tab === "retours") && <Orders orders={list.data.orders} returns={tab === "retours"} supplierFor={supplierFor} updateOrder={updateOrder} pdf={pdf} returnLine={setReturnLine} />}
          {tab === "receptions" && <Receipts rows={list.data.receipts} supplierFor={supplierFor} receive={setReceiptLine} returnLine={setReturnLine} />}
          {tab === "stock" && <Stock parts={list.data.parts} data={p.demoData} demo={DEMO_BUILD} edit={setPartEditor} adjust={setAdjustPart} compare={(part) => { setComparePart(part); setCompareReference(part.oem_reference || part.aftermarket_reference || part.sku); }} />}
          {tab === "fournisseurs" && <Suppliers suppliers={list.data.suppliers} edit={setSupplierEditor} />}
          {tab === "historique" && <HistoryList rows={list.data.movements} casePlate={(id) => w.data.cases.find((c) => c.id === id)?.plate} />}
          <Pagination page={page} total={list.data.total} change={(next) => go({ page: next })} />
        </>}
    </section>
    {tab === "stock" && !technician && <section className="section-card"><div className="section-row"><h2><SlidersHorizontal size={17} /> Règles de prix par catégorie, fournisseur et client</h2>{(DEMO_BUILD || isAdmin(w.role)) && <button className="button secondary small" onClick={() => setRuleOpen(true)}><Plus size={14} /> Nouvelle règle</button>}</div><p>La règle la plus précise et la plus récente est proposée. Les documents déjà enregistrés ne changent pas.</p>{p.rules.length ? <div className="table-scroll"><table className="rates-table"><thead><tr><th>Règle</th><th>Cible</th><th>Méthode</th><th>Effet</th></tr></thead><tbody>{p.rules.map((rule) => <tr key={rule.id}><td>{rule.label}</td><td>{[rule.category, supplierFor(rule.supplier_id ?? "")?.name, rule.audience].filter(Boolean).join(" · ") || "Toutes les pièces"}</td><td>{rule.method === "margin" ? `Taux de marque ${rule.value} %` : `Coefficient ${rule.value}`}</td><td>{day(rule.effective_from)}</td></tr>)}</tbody></table></div> : <div className="empty-small">Aucune règle additionnelle : le prix de chaque fiche pièce est utilisé.</div>}</section>}

    {requestOpen && <PartRequestForm taskId={search.task} close={() => {
      setRequestOpen(false);
      if (search.new) void navigate({ to: ".", search: (prev) => ({ ...prev, new: undefined, task: undefined }) });
    }} />}
    {supplierEditor && <SupplierForm row={supplierEditor === "new" ? null : supplierEditor} close={() => setSupplierEditor(null)} />}
    {partEditor && <PartForm row={partEditor === "new" ? null : partEditor} close={() => setPartEditor(null)} />}
    {ruleOpen && <PriceRuleForm close={() => setRuleOpen(false)} />}
    {orderRequest && <OrderForm request={orderRequest === "new" ? undefined : orderRequest} close={() => setOrderRequest(null)} />}
    {linkRequest && <LinkPartForm request={linkRequest} close={() => setLinkRequest(null)} done={setOrderRequest} />}
    {receiptLine && <ReceiptForm line={receiptLine} close={() => setReceiptLine(null)} />}
    {returnLine && <ReturnForm line={returnLine} close={() => setReturnLine(null)} />}
    {adjustPart && <StockAdjustForm part={adjustPart} close={() => setAdjustPart(null)} />}
    {planTask && <Modal title="Reprendre les travaux" description="La pièce est disponible. Proposez un créneau ; les conflits sont signalés avant l’enregistrement." close={() => setPlanTask(null)} wide><PlanForm task={planTask} onDone={() => setPlanTask(null)} /></Modal>}
    {comparePart && <Modal title={`Comparer les fournisseurs · ${comparePart.name}`} description="Comparez les fiches ayant exactement la même référence OEM, équipementier ou interne." close={() => setComparePart(null)} wide>
      <label className="form-field"><span>Référence à comparer</span><input value={compareReference} onChange={(e) => setCompareReference(e.target.value)} /></label>
      <Comparison reference={compareReference} />
    </Modal>}
  </WorkshopShell>;
}

function Requests({ list, technician, taskFor, caseFor, partFor, stock, requestAction, order, plan, link, delivery }: {
  list: PartRequest[]; technician: boolean;
  taskFor: (r: PartRequest) => Task | undefined; caseFor: (r: PartRequest) => ReturnType<typeof caseForPlaceholder>;
  partFor: (id: string | null) => Part | undefined; stock: Record<string, { available: number }>;
  requestAction: (r: PartRequest, action: string) => void; order: (r: PartRequest) => void; plan: (task: Task) => void;
  link: (r: PartRequest) => void; delivery?: (r: PartRequest) => ReactNode;
}) {
  if (!list.length) return <div className="empty-small">Aucune demande dans cette vue.</div>;
  return <div className="parts-card-list">{list.map((request) => {
    const task = taskFor(request);
    const c = caseFor(request);
    const part = partFor(request.part_id);
    const available = request.part_id ? stock[request.part_id]?.available ?? 0 : 0;
    return <article className="part-request-card" key={request.id}>
      <div className="part-card-head"><div>{c && <Plate value={c.plate} />}<h2>{request.designation}</h2><p>{c ? `${c.brand} ${c.model} · ${c.client_name} · ` : ""}{task?.title ?? "Intervention"}</p></div><PartStatus status={request.status} /></div>
      <div className="part-request-facts"><span>Quantité <b>{quantity(request.quantity)}</b></span><span>OEM <b>{request.oem_reference || "—"}</b></span><span>Équipementier <b>{request.aftermarket_reference || "—"}</b></span><span>Demandée le <b>{dateTime(request.created_at)}</b></span></div>
      <div className="quote-actions">{request.urgent && <span className="badge warning">Urgent</span>}{request.blocking && !["Reçue", "Réservée", "Utilisée", "Refusée", "Annulée"].includes(request.status) && <span className="badge warning">Travaux bloqués</span>}<PrivateFile path={request.photo_path} label="Voir la photo" /></div>
      {delivery?.(request)}
      {request.comment && <p className="internal-note">{request.comment}</p>}
      <div className="quote-actions">
        {!technician && request.status === "En validation" && <><button className="button primary small" onClick={() => requestAction(request, "validate")}><Check size={14} /> Valider</button><button className="button secondary small" onClick={() => requestAction(request, "refuse")}><X size={14} /> Refuser</button></>}
        {!technician && request.status === "Validée" && !request.part_id && <button className="button primary small" onClick={() => link(request)}><ShoppingCart size={14} /> Associer une référence et commander</button>}
        {!technician && request.status === "Validée" && request.part_id && <><button className="button primary small" disabled={!part} onClick={() => order(request)}><ShoppingCart size={14} /> Transformer en commande</button><button className="button secondary small" disabled={!part || available < request.quantity} title={!part ? "Associez une pièce du catalogue" : available < request.quantity ? "Stock disponible insuffisant" : ""} onClick={() => requestAction(request, "reserve")}><PackageCheck size={14} /> Réserver ({quantity(available)} dispo)</button></>}
        {["Réservée", "Reçue"].includes(request.status) && <><button className="button primary small" onClick={() => requestAction(request, "consume")}><ArrowDownToLine size={14} /> Consommer sur le dossier</button>{task && <button className="button secondary small" onClick={() => plan(task)}><FileClock size={14} /> Proposer un créneau</button>}</>}
        {["En validation", "Validée", "Réservée", "Refusée"].includes(request.status) && <button className="button secondary small" onClick={() => requestAction(request, "cancel")}>Annuler</button>}
      </div>
    </article>;
  })}</div>;
}
/** Demandes de pièces d’un dossier, avec les mêmes actions que la page Pièces. */
export function CaseParts({ caseId, tasks, closed }: { caseId: string; tasks: Task[]; closed: boolean }) {
  const w = useWorkshop();
  const p = useParts();
  const technician = !DEMO_BUILD && !isOffice(w.role);
  const ids = tasks.map((t) => t.id).sort();
  const [asking, setAsking] = useState(false);
  const [order, setOrder] = useState<PartRequest | null>(null);
  const [plan, setPlan] = useState<Task | null>(null);
  const q = useQuery({
    queryKey: ["parts", "case", w.user?.id, ids],
    enabled: !DEMO_BUILD && ids.length > 0,
    queryFn: async () => {
      const r = await supabase.from("part_requests").select("*").in("task_id", ids).order("created_at", { ascending: false });
      if (r.error) throw r.error;
      return r.data as PartRequest[];
    },
  });
  const list = DEMO_BUILD ? p.demoData.requests.filter((r) => ids.includes(r.task_id)) : (q.data ?? []);
  const [linking, setLinking] = useState<PartRequest | null>(null);
  const [receiving, setReceiving] = useState<PurchaseOrderLine | null>(null);
  // Dates sans prix ni fournisseur, lisibles par toute l’équipe du dossier.
  const dates = useQuery({
    queryKey: ["parts", "deliveries", w.user?.id, caseId, ids],
    enabled: !DEMO_BUILD && list.length > 0,
    queryFn: async () => {
      const r = await supabase.rpc("case_part_deliveries", { p_case: caseId });
      if (r.error) throw r.error;
      return r.data as Record<string, { expected: string | null; received: number }>;
    },
  });
  const orders = useQuery({
    queryKey: ["parts", "case-orders", w.user?.id, caseId, list.map((r) => r.id)],
    enabled: !DEMO_BUILD && !technician && list.length > 0,
    queryFn: async () => {
      const r = await supabase.from("purchase_order_lines").select("*,order:purchase_orders(*)").in("request_id", list.map((x) => x.id)).order("created_at", { ascending: false });
      if (r.error) throw r.error;
      return r.data as unknown as (PurchaseOrderLine & { order: PurchaseOrder })[];
    },
  });
  const delivery = (r: PartRequest) => {
    const d = dates.data?.[r.id], line = orders.data?.find((l) => l.request_id === r.id);
    if (!d && !line) return null;
    const waiting = ["À commander", "Commandée", "Partiellement reçue"].includes(r.status);
    const late = waiting && !!d?.expected && d.expected < dayKey(new Date());
    return <div className="quote-actions dos-delivery">
      {waiting && <span className={late ? "warning-text" : ""}><Truck size={14} /> {d?.expected ? `${late ? "En retard, prévue" : "Livraison prévue"} le ${new Date(`${d.expected}T12:00`).toLocaleDateString("fr-FR")}` : "Date de livraison non renseignée"}{line ? ` · ${line.order.number}` : ""}</span>}
      {!closed && line?.order.status === "À commander" && <button type="button" className="button primary small" disabled={p.busy} onClick={() => void p.act("order_status", line.order.id, { status: "Commandée" }).catch(() => undefined)}>Commande passée au fournisseur</button>}
      {!closed && line && line.received_quantity < line.quantity && ["Commandée", "Expédiée", "Partiellement réceptionnée", "En retard"].includes(line.order.status) && <button type="button" className="button primary small" onClick={() => setReceiving(line)}><PackageCheck size={14} /> Réceptionner</button>}
    </div>;
  };
  const totals = requestStatuses.map((s) => [s, list.filter((r) => r.status === s).length] as const).filter(([, n]) => n > 0);
  const stock = Object.fromEntries(p.catalog.map((item) => [item.id, { available: item.available }]));
  const open = tasks.filter((t) => t.status !== "Terminée");
  return <section className="section-card">
    <div className="section-row"><h2>Pièces du dossier</h2>{!closed && open.length > 0 && <button type="button" className="button secondary small" onClick={() => setAsking(true)}><PackagePlus size={15} /> Demander une pièce</button>}</div>
    {totals.length > 0 && <p className="dos-totals">{totals.map(([s, n]) => <span key={s}><b>{n}</b> {s.toLowerCase()}</span>)}</p>}
    {q.isError ? <p className="form-hint">Les demandes n’ont pas pu être chargées. <button type="button" className="text-button" onClick={() => void q.refetch()}>Réessayer</button></p>
      : <Requests list={list} technician={technician} taskFor={(r) => tasks.find((t) => t.id === r.task_id)} caseFor={() => undefined} partFor={(id) => p.parts.find((part) => part.id === id)} stock={stock}
        requestAction={(r, action) => void p.act("request_action", r.id, { action, operation_key: crypto.randomUUID() }).catch(() => undefined)} order={setOrder} plan={setPlan} link={setLinking} delivery={delivery} />}
    {linking && <LinkPartForm request={linking} close={() => setLinking(null)} done={setOrder} />}
    {receiving && <ReceiptForm line={receiving} close={() => setReceiving(null)} />}
    {asking && <PartRequestForm taskId={open.length === 1 ? open[0]!.id : undefined} close={() => setAsking(false)} />}
    {order && <OrderForm request={order} close={() => setOrder(null)} />}
    {plan && <Modal title="Reprendre les travaux" description="La pièce est disponible. Proposez un créneau ; les conflits sont signalés avant l’enregistrement." close={() => setPlan(null)} wide><PlanForm task={plan} onDone={() => setPlan(null)} /></Modal>}
  </section>;
}

function caseForPlaceholder(_r: PartRequest) { return undefined as { id: string; plate: string; brand: string; model: string; client_name: string } | undefined; }

function Orders({ orders, returns, supplierFor, updateOrder, pdf, returnLine }: { orders: OrderRow[]; returns: boolean; supplierFor: (id: string) => Supplier | undefined; updateOrder: (o: PurchaseOrder, status: string) => void; pdf: (o: OrderRow) => void; returnLine: (line: PurchaseOrderLine) => void }) {
  if (!orders.length) return <div className="empty-small">{returns ? "Aucun retour ou avoir dans cette vue." : "Aucune commande dans cette vue."}</div>;
  return <div className="table-scroll"><table className="parts-table"><thead><tr><th>Commande</th><th>Fournisseur</th><th>Pièces</th><th>Livraison</th><th>Total achat HT</th><th>Statut</th><th>Actions</th></tr></thead><tbody>{orders.map((order) => {
    const totals = orderTotals(order.lines, order.delivery_fee);
    const effective = effectiveOrderStatus(order);
    return <tr key={order.id}><td><b>{order.number}</b><span className="table-subtext">Créée le {day(order.created_at)}</span></td><td>{supplierFor(order.supplier_id)?.name ?? "Fournisseur"}</td><td>{order.lines.map((line) => <span className="order-line-summary" key={line.id}>{quantity(line.quantity)} × {line.description}<small>{quantity(line.received_quantity)} reçue(s) · {quantity(line.returned_quantity)} retournée(s)</small>{returns && line.received_quantity > line.returned_quantity && <button className="text-button" onClick={() => returnLine(line)}><RotateCcw size={12} /> Nouveau retour</button>}</span>)}</td><td>{day(order.expected_date)}{effective === "En retard" && <span className="block-note"><AlertTriangle size={12} /> En retard</span>}</td><td><b>{eur(totals.purchase)}</b><span className="table-subtext">Marge interne {eur(totals.margin)}</span></td><td><PartStatus status={effective} /><select className="order-status-select" aria-label={`Statut de la commande ${order.number}`} value={order.status} onChange={(e) => updateOrder(order, e.target.value)}>{orderStatuses.map((s) => <option key={s}>{s}</option>)}</select></td><td><button className="button secondary small" onClick={() => pdf(order)}><Download size={14} /> PDF</button></td></tr>;
  })}</tbody></table></div>;
}

function Receipts({ rows, supplierFor, receive, returnLine }: { rows: ReceiptRow[]; supplierFor: (id: string) => Supplier | undefined; receive: (line: PurchaseOrderLine) => void; returnLine: (line: PurchaseOrderLine) => void }) {
  if (!rows.length) return <div className="empty-small">Aucune ligne de commande à réceptionner.</div>;
  return <div className="table-scroll"><table className="parts-table"><thead><tr><th>Commande</th><th>Pièce et référence</th><th>Quantités</th><th>Prix réel HT</th><th>Contrôles et documents</th><th>Action</th></tr></thead><tbody>{rows.map((line) => {
    const remaining = line.quantity - line.received_quantity;
    const canReceive = remaining > 0 && line.order && ["Commandée", "Expédiée", "Partiellement réceptionnée", "En retard"].includes(line.order.status);
    return <tr key={line.id}><td><b>{line.order?.number}</b><span className="table-subtext">{supplierFor(line.order?.supplier_id ?? "")?.name}</span></td><td><b>{line.description}</b><span className="table-subtext">{line.reference || "Référence à contrôler"}</span></td><td>{quantity(line.received_quantity)} / {quantity(line.quantity)}<span className="table-subtext">Reste {quantity(remaining)}</span></td><td>{line.actual_unit_price === null ? "—" : eur(line.actual_unit_price)}</td><td><span className="table-subtext">{line.reference_checked ? "Référence ✓" : "Référence à contrôler"} · {line.quantity_checked ? "quantité ✓" : "quantité à contrôler"} · {line.conforming ? "conforme ✓" : "conformité à contrôler"}</span><PrivateFile path={line.delivery_note_path} label="Bon de livraison" /><PrivateFile path={line.invoice_path} label="Facture fournisseur" /></td><td><div className="quote-actions">{canReceive && <button className="button primary small" onClick={() => receive(line)}><PackageCheck size={14} /> Réceptionner</button>}{line.received_quantity > line.returned_quantity && <button className="button secondary small" onClick={() => returnLine(line)}><RotateCcw size={14} /> Retour</button>}</div></td></tr>;
  })}</tbody></table></div>;
}

function Stock({ parts, data, demo, edit, adjust, compare }: { parts: Part[]; data: PartsData; demo: boolean; edit: (part: Part) => void; adjust: (part: Part) => void; compare: (part: Part) => void }) {
  const p = useParts();
  const rows = stockRows(demo ? parts : p.parts, data.movements, data.orders, data.lines);
  if (!parts.length) return <div className="empty-small">Aucune pièce dans cette vue.</div>;
  return <div className="table-scroll"><table className="parts-table"><thead><tr><th>Référence et emplacement</th><th>Disponible</th><th>Réservé</th><th>Commandé</th><th>Mini / maxi</th><th>Valeur HT</th><th>Vente et marge</th><th>Actions</th></tr></thead><tbody>{parts.map((part) => {
    const embedded = (part as Part & { stock?: { on_hand: number; reserved: number; ordered: number } }).stock;
    const calculated = rows[part.id];
    const current = demo ? calculated : embedded ? { on_hand: embedded.on_hand, reserved: embedded.reserved, ordered: embedded.ordered, available: embedded.on_hand - embedded.reserved, value: embedded.on_hand * part.purchase_price } : p.catalog.find((item) => item.id === part.id);
    const available = current?.available ?? 0;
    const sale = partSalePrice(part, p.rules);
    const margins = partMargins(part.purchase_price, sale);
    const alert = part.stock_min > 0 && available <= part.stock_min;
    return <tr key={part.id} className={alert ? "stock-alert-row" : ""}><td><b>{part.sku} · {part.name}</b><span className="table-subtext">{part.category} · {part.location || "Emplacement à définir"}</span></td><td><b>{quantity(available)}</b>{alert && <span className="block-note"><AlertTriangle size={12} /> Stock minimum atteint</span>}</td><td>{quantity(current?.reserved ?? 0)}</td><td>{quantity(current && "ordered" in current ? current.ordered : 0)}</td><td>{quantity(part.stock_min)} / {quantity(part.stock_max)}</td><td>{eur(current && "value" in current ? current.value ?? 0 : (current?.on_hand ?? 0) * part.purchase_price)}</td><td><b>{eur(sale)}</b><span className="table-subtext">{eur(margins.amount)} · marge {margins.margin_rate ?? "—"} % · marque {margins.markup_rate ?? "—"} %</span></td><td><div className="quote-actions"><button className="icon-button" aria-label={`Modifier ${part.name}`} onClick={() => edit(part)}><Pencil size={15} /></button><button className="button secondary small" onClick={() => adjust(part)}>Ajuster</button><button className="button secondary small" onClick={() => compare(part)}><Scale size={14} /> Comparer</button></div></td></tr>;
  })}</tbody></table></div>;
}

function Suppliers({ suppliers, edit }: { suppliers: Supplier[]; edit: (supplier: Supplier) => void }) {
  if (!suppliers.length) return <div className="empty-small">Aucun fournisseur dans cette vue.</div>;
  return <div className="supplier-grid">{suppliers.map((supplier) => <article className="supplier-card" key={supplier.id}><div className="section-row"><h2><Truck size={17} /> {supplier.name}</h2><button className="icon-button" aria-label={`Modifier ${supplier.name}`} onClick={() => edit(supplier)}><Pencil size={15} /></button></div><p>{supplier.address || "Adresse à renseigner"}</p><dl className="plan-facts"><dt>Contact</dt><dd>{supplier.contact_name || "—"}</dd><dt>Téléphone</dt><dd>{supplier.phone || "—"}</dd><dt>E-mail</dt><dd>{supplier.email || "—"}</dd><dt>Livraison</dt><dd>{supplier.delivery_terms || "—"}</dd><dt>Paiement</dt><dd>{supplier.payment_terms || "—"}</dd><dt>Tarifs</dt><dd>{supplier.pricing_terms || "—"}</dd></dl>{supplier.notes && <p className="internal-note">{supplier.notes}</p>}<PartStatus status={supplier.active ? "Actif" : "Inactif"} /></article>)}</div>;
}

const movementLabels: Record<string, string> = { reception: "Réception", reservation: "Réservation", release: "Libération", consumption: "Consommation", return: "Retour fournisseur", adjustment: "Ajustement" };
function HistoryList({ rows, casePlate }: { rows: MovementRow[]; casePlate: (id: string) => string | undefined }) {
  if (!rows.length) return <div className="empty-small">Aucun mouvement dans cette vue.</div>;
  return <div className="table-scroll"><table className="parts-table"><thead><tr><th>Date</th><th>Mouvement</th><th>Pièce</th><th>Quantité</th><th>Dossier</th><th>Motif</th></tr></thead><tbody>{rows.map((movement) => <tr key={movement.id}><td>{dateTime(movement.created_at)}</td><td><PartStatus status={movementLabels[movement.kind] ?? movement.kind} /></td><td><b>{movement.part?.sku}</b><span className="table-subtext">{movement.part?.name}</span></td><td>{movement.quantity > 0 ? "+" : ""}{quantity(movement.quantity)}</td><td>{movement.case_id ? casePlate(movement.case_id) ?? "Dossier" : "Stock général"}</td><td>{movement.note}</td></tr>)}</tbody></table></div>;
}

function Comparison({ reference }: { reference: string }) {
  const p = useParts();
  const offers = compareSuppliers(p.parts, p.suppliers, reference);
  if (!reference.trim()) return <div className="empty-small">Saisissez une référence complète.</div>;
  if (!offers.length) return <div className="empty-small">Aucune autre fiche avec cette référence exacte. Ajoutez les offres des fournisseurs comme fiches pièces pour les comparer.</div>;
  return <div className="table-scroll"><table className="parts-table"><thead><tr><th>Fournisseur</th><th>Référence</th><th>Achat HT</th><th>Délai</th><th>Vente proposée</th></tr></thead><tbody>{offers.map(({ part, supplier }) => <tr key={part.id}><td>{supplier?.name ?? "À définir"}</td><td>{part.sku}</td><td><b>{eur(part.purchase_price)}</b></td><td>{part.delivery_days} jour(s)</td><td>{eur(partSalePrice(part, p.rules))}</td></tr>)}</tbody></table></div>;
}
