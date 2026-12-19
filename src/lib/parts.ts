import type { Task } from "./workshop";

export const orderStatuses = [
  "À commander",
  "Commandée",
  "Expédiée",
  "Partiellement réceptionnée",
  "Réceptionnée",
  "En retard",
  "Retournée",
  "Avoir en attente",
  "Avoir reçu",
] as const;
export type OrderStatus = (typeof orderStatuses)[number];
export const requestStatuses = [
  "En validation",
  "Validée",
  "Refusée",
  "À commander",
  "Réservée",
  "Commandée",
  "Partiellement reçue",
  "Reçue",
  "Utilisée",
  "Annulée",
] as const;
export type PartRequestStatus = (typeof requestStatuses)[number];
export const saleMethods = ["manual", "coefficient", "margin"] as const;
export type SaleMethod = (typeof saleMethods)[number];
export const partAudiences = ["", "Particulier", "Professionnel", "Assurance"] as const;

export type Supplier = {
  id: string;
  name: string;
  address: string;
  phone: string;
  email: string;
  contact_name: string;
  pricing_terms: string;
  payment_terms: string;
  delivery_terms: string;
  notes: string;
  active: boolean;
  created_at: string;
  updated_at: string;
};
export type Part = {
  id: string;
  sku: string;
  name: string;
  category: string;
  oem_reference: string;
  aftermarket_reference: string;
  supplier_id: string | null;
  location: string;
  purchase_price: number;
  sale_method: SaleMethod;
  coefficient: number;
  margin_rate: number;
  sale_price: number;
  vat_rate: number;
  stock_min: number;
  stock_max: number;
  delivery_days: number;
  active: boolean;
  created_at: string;
  updated_at: string;
};
export type PartPriceRule = {
  id: string;
  label: string;
  category: string;
  supplier_id: string | null;
  audience: "" | "Particulier" | "Professionnel" | "Assurance";
  method: "coefficient" | "margin";
  value: number;
  active: boolean;
  effective_from: string;
  created_at: string;
};
export type PartRequest = {
  id: string;
  task_id: string;
  part_id: string | null;
  designation: string;
  oem_reference: string;
  aftermarket_reference: string;
  quantity: number;
  photo_path: string;
  comment: string;
  urgent: boolean;
  blocking: boolean;
  status: PartRequestStatus;
  requested_by: string;
  validated_by: string | null;
  created_at: string;
  updated_at: string;
};
export type PurchaseOrder = {
  id: string;
  number: string;
  supplier_id: string;
  status: OrderStatus;
  delivery_fee: number;
  expected_date: string | null;
  ordered_at: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
};
export type PurchaseOrderLine = {
  id: string;
  order_id: string;
  request_id: string | null;
  part_id: string;
  description: string;
  reference: string;
  quantity: number;
  received_quantity: number;
  returned_quantity: number;
  unit_price: number;
  sale_price: number;
  discount_rate: number;
  actual_unit_price: number | null;
  reference_checked: boolean;
  quantity_checked: boolean;
  conforming: boolean;
  delivery_note_path: string;
  invoice_path: string;
  created_at: string;
};
export type StockMovement = {
  id: string;
  part_id: string;
  request_id: string | null;
  order_line_id: string | null;
  case_id: string | null;
  kind: "reception" | "reservation" | "release" | "consumption" | "return" | "adjustment";
  quantity: number;
  unit_price: number;
  note: string;
  operation_key: string | null;
  actor_id: string | null;
  created_at: string;
};
export type PartCatalog = {
  id: string;
  sku: string;
  name: string;
  category: string;
  oem_reference: string;
  aftermarket_reference: string;
  location: string;
  active: boolean;
  on_hand: number;
  reserved: number;
  available: number;
};
export type StockRow = {
  part_id: string;
  on_hand: number;
  reserved: number;
  ordered: number;
  available: number;
  value: number;
};
export type PartsData = {
  suppliers: Supplier[];
  parts: Part[];
  rules: PartPriceRule[];
  requests: PartRequest[];
  orders: PurchaseOrder[];
  lines: PurchaseOrderLine[];
  movements: StockMovement[];
};
export type PartPayload = Record<string, unknown>;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
export const quantity = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 3 });
export const dayKey = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

/** Prix proposé au moment de la saisie ; la commande ou le devis conserve ensuite son propre montant. */
export function partSalePrice(part: Part, rules: PartPriceRule[], audience = "", at = dayKey()) {
  const candidates = rules
    .filter((rule) => {
      if (!rule.active || rule.effective_from > at) return false;
      if (rule.category && rule.category !== part.category) return false;
      if (rule.supplier_id && rule.supplier_id !== part.supplier_id) return false;
      if (rule.audience && rule.audience !== audience) return false;
      return true;
    })
    .sort((a, b) => {
      const specificity = (r: PartPriceRule) => Number(!!r.category) + Number(!!r.supplier_id) + Number(!!r.audience);
      return specificity(b) - specificity(a) || b.effective_from.localeCompare(a.effective_from) || b.created_at.localeCompare(a.created_at);
    });
  const rule = candidates[0];
  const method = rule?.method ?? part.sale_method;
  if (method === "manual") return round2(part.sale_price);
  if (method === "coefficient") return round2(part.purchase_price * (rule?.value ?? part.coefficient));
  const margin = rule?.value ?? part.margin_rate;
  return margin >= 100 ? 0 : round2(part.purchase_price / (1 - margin / 100));
}

/** Taux de marge = marge / achat ; taux de marque = marge / vente. */
export function partMargins(purchase: number, sale: number) {
  const amount = round2(sale - purchase);
  return {
    amount,
    margin_rate: purchase > 0 ? round2((amount / purchase) * 100) : null,
    markup_rate: sale > 0 ? round2((amount / sale) * 100) : null,
  };
}

export function stockRows(parts: Part[], movements: StockMovement[], orders: PurchaseOrder[], lines: PurchaseOrderLine[]) {
  const result: Record<string, StockRow> = {};
  for (const part of parts) {
    const own = movements.filter((m) => m.part_id === part.id);
    const onHand = own
      .filter((m) => ["reception", "consumption", "return", "adjustment"].includes(m.kind))
      .reduce((sum, m) => sum + m.quantity, 0);
    const reserved = -own
      .filter((m) => ["reservation", "release"].includes(m.kind))
      .reduce((sum, m) => sum + m.quantity, 0) || 0;
    const ordered = lines
      .filter((line) => {
        if (line.part_id !== part.id) return false;
        const order = orders.find((o) => o.id === line.order_id);
        return order && ["Commandée", "Expédiée", "Partiellement réceptionnée", "En retard"].includes(order.status);
      })
      .reduce((sum, line) => sum + Math.max(line.quantity - line.received_quantity - line.returned_quantity, 0), 0);
    result[part.id] = {
      part_id: part.id,
      on_hand: onHand,
      reserved,
      ordered,
      available: onHand - reserved,
      value: round2(onHand * part.purchase_price),
    };
  }
  return result;
}

export function effectiveOrderStatus(order: PurchaseOrder, today = dayKey()): OrderStatus {
  if (
    order.expected_date &&
    order.expected_date < today &&
    ["Commandée", "Expédiée", "Partiellement réceptionnée"].includes(order.status)
  )
    return "En retard";
  return order.status;
}

export function orderTotals(lines: PurchaseOrderLine[], deliveryFee: number) {
  const purchase = lines.reduce(
    (sum, line) => sum + line.quantity * line.unit_price * (1 - line.discount_rate / 100),
    0,
  );
  const sale = lines.reduce((sum, line) => sum + line.quantity * line.sale_price, 0);
  return { purchase: round2(purchase + deliveryFee), sale: round2(sale), margin: round2(sale - purchase - deliveryFee) };
}

export function compareSuppliers(parts: Part[], suppliers: Supplier[], reference: string) {
  const ref = reference.trim().toLocaleLowerCase("fr-FR");
  if (!ref) return [];
  return parts
    .filter((part) =>
      [part.sku, part.oem_reference, part.aftermarket_reference].some((value) => value.toLocaleLowerCase("fr-FR") === ref),
    )
    .map((part) => ({ part, supplier: suppliers.find((s) => s.id === part.supplier_id) }))
    .sort((a, b) => a.part.purchase_price - b.part.purchase_price || a.part.delivery_days - b.part.delivery_days);
}

const supplier = (id: string, name: string, now: string): Supplier => ({
  id,
  name,
  address: "Adresse fictive de démonstration",
  phone: "03 00 00 00 00",
  email: "contact@example.fr",
  contact_name: "Contact fictif",
  pricing_terms: "Conditions fictives",
  payment_terms: "30 jours · démonstration",
  delivery_terms: "24 à 48 h · démonstration",
  notes: "Fournisseur fictif, sans commande réelle.",
  active: true,
  created_at: now,
  updated_at: now,
});
const part = (id: string, sku: string, name: string, supplierId: string, price: number, now: string): Part => ({
  id,
  sku,
  name,
  category: "Freinage",
  oem_reference: `OEM-${sku}`,
  aftermarket_reference: `EQ-${sku}`,
  supplier_id: supplierId,
  location: id === "part-1" ? "A-01" : "B-02",
  purchase_price: price,
  sale_method: "coefficient",
  coefficient: 1.6,
  margin_rate: 30,
  sale_price: round2(price * 1.6),
  vat_rate: 20,
  stock_min: 2,
  stock_max: 10,
  delivery_days: id === "part-1" ? 2 : 4,
  active: true,
  created_at: now,
  updated_at: now,
});

export function makePartsDemo(now = new Date().toISOString()): PartsData {
  const suppliers = [supplier("supplier-1", "Auto Pièces Démonstration", now), supplier("supplier-2", "Équipementier Fictif du Nord", now)];
  const parts = [
    part("part-1", "DEMO-FREIN-01", "Plaquettes de frein fictives", "supplier-1", 42, now),
    { ...part("part-2", "DEMO-FREIN-02", "Jeu de plaquettes équivalent fictif", "supplier-2", 38, now), category: "Freinage", oem_reference: "OEM-DEMO-FREIN-01", aftermarket_reference: "EQ-DEMO-FREIN-01" },
    { ...part("part-3", "DEMO-GLACE-01", "Pare-brise fictif", "supplier-2", 180, now), category: "Vitrage", stock_min: 1 },
  ];
  const requests: PartRequest[] = [{
    id: "request-demo-1",
    task_id: "t-1-2",
    part_id: "part-1",
    designation: "Plaquettes de frein fictives",
    oem_reference: "OEM-DEMO-FREIN-01",
    aftermarket_reference: "EQ-DEMO-FREIN-01",
    quantity: 1,
    photo_path: "",
    comment: "Demande fictive pour présenter la validation.",
    urgent: true,
    blocking: true,
    status: "En validation",
    requested_by: "person-2",
    validated_by: null,
    created_at: now,
    updated_at: now,
  }];
  const orders: PurchaseOrder[] = [{
    id: "order-demo-1",
    number: "BC-DEMO-0001",
    supplier_id: "supplier-2",
    status: "Commandée",
    delivery_fee: 8,
    expected_date: dayKey(new Date(Date.now() + 2 * 86400000)),
    ordered_at: now,
    notes: "Commande entièrement fictive.",
    created_at: now,
    updated_at: now,
  }];
  const lines: PurchaseOrderLine[] = [{
    id: "line-demo-1",
    order_id: "order-demo-1",
    request_id: null,
    part_id: "part-3",
    description: "Pare-brise fictif",
    reference: "DEMO-GLACE-01",
    quantity: 2,
    received_quantity: 0,
    returned_quantity: 0,
    unit_price: 180,
    sale_price: 288,
    discount_rate: 0,
    actual_unit_price: null,
    reference_checked: false,
    quantity_checked: false,
    conforming: false,
    delivery_note_path: "",
    invoice_path: "",
    created_at: now,
  }];
  const movements: StockMovement[] = [
    { id: "movement-demo-1", part_id: "part-1", request_id: null, order_line_id: null, case_id: null, kind: "reception", quantity: 5, unit_price: 42, note: "Stock initial fictif", operation_key: "demo-1", actor_id: null, created_at: now },
    { id: "movement-demo-2", part_id: "part-2", request_id: null, order_line_id: null, case_id: null, kind: "reception", quantity: 1, unit_price: 38, note: "Stock initial fictif", operation_key: "demo-2", actor_id: null, created_at: now },
  ];
  return { suppliers, parts, rules: [], requests, orders, lines, movements };
}

function text(p: PartPayload, key: string, fallback = "") {
  const value = p[key];
  return typeof value === "string" ? value : fallback;
}
function num(p: PartPayload, key: string, fallback = 0) {
  const value = Number(p[key] ?? fallback);
  if (!Number.isFinite(value)) throw Error("Valeur numérique invalide");
  return value;
}
function bool(p: PartPayload, key: string, fallback = false) {
  return typeof p[key] === "boolean" ? p[key] : p[key] === "true" ? true : p[key] === "false" ? false : fallback;
}
function linesPayload(p: PartPayload) {
  if (!Array.isArray(p["lines"])) throw Error("Ajoutez au moins une ligne");
  return p["lines"] as Record<string, unknown>[];
}

export function partsDemoAction(data: PartsData, action: string, id: string | null, p: PartPayload, now: string, tasks: Task[]): PartsData {
  const d = structuredClone(data);
  if (action === "supplier_save") {
    const current = d.suppliers.find((s) => s.id === id);
    const values: Supplier = {
      id: id ?? `supplier-${now}`,
      name: text(p, "name").trim(),
      address: text(p, "address"), phone: text(p, "phone"), email: text(p, "email"),
      contact_name: text(p, "contact_name"), pricing_terms: text(p, "pricing_terms"),
      payment_terms: text(p, "payment_terms"), delivery_terms: text(p, "delivery_terms"),
      notes: text(p, "notes"), active: bool(p, "active", true), created_at: current?.created_at ?? now, updated_at: now,
    };
    if (!values.name) throw Error("Raison sociale obligatoire");
    d.suppliers = current ? d.suppliers.map((s) => s.id === id ? values : s) : [values, ...d.suppliers];
    return d;
  }
  if (action === "part_save") {
    const current = d.parts.find((part) => part.id === id);
    const base: Part = {
      id: id ?? `part-${now}`, sku: text(p, "sku").toUpperCase().trim(), name: text(p, "name").trim(),
      category: text(p, "category", "Autre"), oem_reference: text(p, "oem_reference"),
      aftermarket_reference: text(p, "aftermarket_reference"), supplier_id: text(p, "supplier_id") || null,
      location: text(p, "location"), purchase_price: num(p, "purchase_price"),
      sale_method: text(p, "sale_method", "manual") as SaleMethod, coefficient: num(p, "coefficient", 1),
      margin_rate: num(p, "margin_rate", 30), sale_price: num(p, "sale_price"), vat_rate: num(p, "vat_rate", 20),
      stock_min: num(p, "stock_min"), stock_max: num(p, "stock_max"), delivery_days: num(p, "delivery_days"),
      active: bool(p, "active", true), created_at: current?.created_at ?? now, updated_at: now,
    };
    if (!base.sku || !base.name || base.purchase_price < 0) throw Error("Référence, désignation ou prix invalide");
    base.sale_price = partSalePrice(base, []);
    d.parts = current ? d.parts.map((part) => part.id === id ? base : part) : [base, ...d.parts];
    return d;
  }
  if (action === "price_rule_save") {
    const rule: PartPriceRule = {
      id: `rule-${now}`, label: text(p, "label").trim(), category: text(p, "category"),
      supplier_id: text(p, "supplier_id") || null, audience: text(p, "audience") as PartPriceRule["audience"],
      method: text(p, "method") as PartPriceRule["method"], value: num(p, "value"), active: true,
      effective_from: text(p, "effective_from", now.slice(0, 10)), created_at: now,
    };
    if (!rule.label || !["coefficient", "margin"].includes(rule.method) || rule.value <= 0 || (rule.method === "margin" && rule.value >= 100)) throw Error("Règle de prix invalide");
    d.rules.unshift(rule);
    return d;
  }
  if (action === "request_save") {
    const task = tasks.find((t) => t.id === text(p, "task_id"));
    if (!task) throw Error("Intervention introuvable");
    const request: PartRequest = {
      id: `request-${now}`, task_id: task.id, part_id: text(p, "part_id") || null,
      designation: text(p, "designation").trim(), oem_reference: text(p, "oem_reference"),
      aftermarket_reference: text(p, "aftermarket_reference"), quantity: num(p, "quantity", 1),
      photo_path: text(p, "photo_path"), comment: text(p, "comment"), urgent: bool(p, "urgent"),
      blocking: bool(p, "blocking"), status: "En validation", requested_by: task.assignee_id ?? "demo",
      validated_by: null, created_at: now, updated_at: now,
    };
    if (!request.designation || request.quantity <= 0) throw Error("Désignation ou quantité invalide");
    d.requests.unshift(request);
    return d;
  }
  if (action === "request_action") {
    const request = d.requests.find((r) => r.id === id);
    if (!request) throw Error("Demande introuvable");
    const kind = text(p, "action");
    const task = tasks.find((t) => t.id === request.task_id);
    if (kind === "validate") request.status = "Validée";
    else if (kind === "refuse") request.status = "Refusée";
    else if (kind === "cancel") {
      const reserved = -d.movements.filter((m) => m.request_id === request.id && ["reservation", "release"].includes(m.kind)).reduce((s, m) => s + m.quantity, 0);
      if (reserved > 0) d.movements.unshift({ id: `movement-${now}`, part_id: request.part_id!, request_id: request.id, order_line_id: null, case_id: task?.case_id ?? null, kind: "release", quantity: reserved, unit_price: 0, note: "Annulation de la réservation", operation_key: `cancel-release:${request.id}`, actor_id: "demo", created_at: now });
      request.status = "Annulée";
    } else if (kind === "reserve") {
      if (request.status !== "Validée" || !request.part_id) throw Error("La demande doit être validée avec une pièce du catalogue");
      const part = d.parts.find((part) => part.id === request.part_id)!;
      const stock = stockRows([part], d.movements, d.orders, d.lines)[part.id]!;
      if (stock.available < request.quantity) throw Error("Stock disponible insuffisant");
      d.movements.unshift({ id: `movement-${now}`, part_id: part.id, request_id: request.id, order_line_id: null, case_id: task?.case_id ?? null, kind: "reservation", quantity: -request.quantity, unit_price: 0, note: "Réservation pour intervention", operation_key: `reserve:${request.id}`, actor_id: "demo", created_at: now });
      request.status = "Réservée";
    } else if (kind === "consume") {
      if (!["Réservée", "Reçue"].includes(request.status)) throw Error("La pièce doit être réservée ou reçue");
      const part = d.parts.find((part) => part.id === request.part_id)!;
      d.movements.unshift(
        { id: `movement-${now}-r`, part_id: part.id, request_id: request.id, order_line_id: null, case_id: task?.case_id ?? null, kind: "release", quantity: request.quantity, unit_price: 0, note: "Consommation de la réservation", operation_key: `${text(p, "operation_key")}:release`, actor_id: "demo", created_at: now },
        { id: `movement-${now}-c`, part_id: part.id, request_id: request.id, order_line_id: null, case_id: task?.case_id ?? null, kind: "consumption", quantity: -request.quantity, unit_price: part.purchase_price, note: "Pièce consommée sur le dossier", operation_key: `${text(p, "operation_key")}:consumption`, actor_id: "demo", created_at: now },
      );
      request.status = "Utilisée";
    } else throw Error("Action inconnue");
    request.updated_at = now;
    return d;
  }
  if (action === "order_save") {
    const supplierId = text(p, "supplier_id");
    if (!d.suppliers.some((s) => s.id === supplierId)) throw Error("Fournisseur obligatoire");
    const orderId = `order-${now}`;
    const order: PurchaseOrder = { id: orderId, number: `BC-DEMO-${String(d.orders.length + 1).padStart(4, "0")}`, supplier_id: supplierId, status: "À commander", delivery_fee: num(p, "delivery_fee"), expected_date: text(p, "expected_date") || null, ordered_at: null, notes: text(p, "notes"), created_at: now, updated_at: now };
    const lines = linesPayload(p).map((line, index): PurchaseOrderLine => ({
      id: `line-${now}-${index}`, order_id: orderId, request_id: text(line, "request_id") || null,
      part_id: text(line, "part_id"), description: text(line, "description"), reference: text(line, "reference"),
      quantity: num(line, "quantity", 1), received_quantity: 0, returned_quantity: 0,
      unit_price: num(line, "unit_price"), sale_price: num(line, "sale_price"), discount_rate: num(line, "discount_rate"),
      actual_unit_price: null, reference_checked: false, quantity_checked: false, conforming: false,
      delivery_note_path: "", invoice_path: "", created_at: now,
    }));
    if (!lines.length || lines.some((l) => !l.part_id || !l.description || l.quantity <= 0)) throw Error("Ligne de commande invalide");
    for (const line of lines) {
      if (!line.request_id) continue;
      const request = d.requests.find((r) => r.id === line.request_id);
      if (!request || request.status !== "Validée") throw Error("La demande doit être validée et non déjà commandée");
      request.status = "À commander";
    }
    d.orders.unshift(order);
    d.lines.push(...lines);
    return d;
  }
  if (action === "order_status") {
    const order = d.orders.find((o) => o.id === id);
    if (!order) throw Error("Commande introuvable");
    const status = text(p, "status") as OrderStatus;
    if (!orderStatuses.includes(status)) throw Error("Statut invalide");
    order.status = status;
    order.expected_date = text(p, "expected_date") || order.expected_date;
    if (status === "Commandée") {
      order.ordered_at ??= now;
      for (const line of d.lines.filter((l) => l.order_id === order.id)) {
        const request = d.requests.find((r) => r.id === line.request_id);
        if (request && ["À commander", "Validée"].includes(request.status)) request.status = "Commandée";
      }
    }
    order.updated_at = now;
    return d;
  }
  if (action === "receipt_save") {
    const op = text(p, "operation_key", `receipt-${now}`);
    if (d.movements.some((m) => m.operation_key === op)) return d;
    const line = d.lines.find((l) => l.id === id);
    if (!line) throw Error("Ligne introuvable");
    const qty = num(p, "quantity");
    if (qty <= 0 || qty > line.quantity - line.received_quantity - line.returned_quantity) throw Error("Quantité reçue invalide");
    if (!bool(p, "reference_checked") || !bool(p, "quantity_checked") || !bool(p, "conforming")) throw Error("Confirmez les trois contrôles");
    const request = d.requests.find((r) => r.id === line.request_id);
    const task = tasks.find((t) => t.id === request?.task_id);
    const actual = num(p, "actual_unit_price", line.unit_price);
    line.received_quantity += qty;
    line.actual_unit_price = actual;
    line.reference_checked = line.quantity_checked = line.conforming = true;
    line.delivery_note_path = text(p, "delivery_note_path", line.delivery_note_path);
    line.invoice_path = text(p, "invoice_path", line.invoice_path);
    d.movements.unshift({ id: `movement-${now}`, part_id: line.part_id, request_id: line.request_id, order_line_id: line.id, case_id: task?.case_id ?? null, kind: "reception", quantity: qty, unit_price: actual, note: text(p, "note"), operation_key: op, actor_id: "demo", created_at: now });
    if (request) {
      d.movements.unshift({ id: `movement-${now}-r`, part_id: line.part_id, request_id: request.id, order_line_id: line.id, case_id: task?.case_id ?? null, kind: "reservation", quantity: -qty, unit_price: 0, note: "Pièce reçue et réservée", operation_key: `${op}:reservation`, actor_id: "demo", created_at: now });
      request.status = line.received_quantity >= line.quantity ? "Reçue" : "Partiellement reçue";
    }
    const part = d.parts.find((part) => part.id === line.part_id);
    if (part) { part.purchase_price = actual; part.sale_price = partSalePrice(part, []); }
    const order = d.orders.find((o) => o.id === line.order_id)!;
    order.status = d.lines.filter((l) => l.order_id === order.id).every((l) => l.received_quantity + l.returned_quantity >= l.quantity) ? "Réceptionnée" : "Partiellement réceptionnée";
    return d;
  }
  if (action === "return_save") {
    const op = text(p, "operation_key", `return-${now}`);
    if (d.movements.some((m) => m.operation_key === op)) return d;
    const line = d.lines.find((l) => l.id === id);
    if (!line) throw Error("Ligne introuvable");
    const qty = num(p, "quantity");
    if (qty <= 0 || qty > line.received_quantity - line.returned_quantity || !text(p, "note").trim()) throw Error("Quantité ou motif de retour invalide");
    const part = d.parts.find((part) => part.id === line.part_id)!;
    if (stockRows([part], d.movements, d.orders, d.lines)[part.id]!.on_hand < qty) throw Error("Stock physique insuffisant");
    const request = d.requests.find((r) => r.id === line.request_id);
    const task = tasks.find((t) => t.id === request?.task_id);
    if (request) {
      d.movements.unshift({ id: `movement-${now}-release`, part_id: line.part_id, request_id: request.id, order_line_id: line.id, case_id: task?.case_id ?? null, kind: "release", quantity: qty, unit_price: 0, note: "Libération pour retour fournisseur", operation_key: `${op}:release`, actor_id: "demo", created_at: now });
      request.status = line.received_quantity - line.returned_quantity === qty ? "Annulée" : "Partiellement reçue";
    }
    line.returned_quantity += qty;
    d.movements.unshift({ id: `movement-${now}`, part_id: line.part_id, request_id: line.request_id, order_line_id: line.id, case_id: task?.case_id ?? null, kind: "return", quantity: -qty, unit_price: line.actual_unit_price ?? line.unit_price, note: text(p, "note"), operation_key: op, actor_id: "demo", created_at: now });
    const order = d.orders.find((o) => o.id === line.order_id)!;
    order.status = "Retournée";
    return d;
  }
  if (action === "stock_adjust") {
    const op = text(p, "operation_key", `adjust-${now}`);
    if (d.movements.some((m) => m.operation_key === op)) return d;
    const part = d.parts.find((part) => part.id === id);
    if (!part) throw Error("Pièce introuvable");
    const qty = num(p, "quantity");
    if (!qty || !text(p, "note").trim()) throw Error("Quantité ou motif invalide");
    const stock = stockRows([part], d.movements, d.orders, d.lines)[part.id]!;
    if (stock.on_hand + qty < 0) throw Error("Le stock physique ne peut pas devenir négatif");
    d.movements.unshift({ id: `movement-${now}`, part_id: part.id, request_id: null, order_line_id: null, case_id: null, kind: "adjustment", quantity: qty, unit_price: part.purchase_price, note: text(p, "note"), operation_key: text(p, "operation_key", `adjust-${now}`), actor_id: "demo", created_at: now });
    return d;
  }
  throw Error("Action pièces inconnue");
}
