import { describe, expect, it } from "vitest";
import {
  compareSuppliers,
  effectiveOrderStatus,
  makePartsDemo,
  orderTotals,
  partMargins,
  partSalePrice,
  partsDemoAction,
  stockRows,
  type PartPriceRule,
} from "@/lib/parts";
import { createPurchaseOrderDocument } from "@/lib/parts-pdf";
import { makeDemo } from "@/lib/workshop";
import { company } from "@/lib/quotes";

const now = "2026-12-19T10:00:00Z";
const tasks = makeDemo().tasks;
const requestLine = (requestId: string) => ({
  request_id: requestId,
  part_id: "part-1",
  description: "Plaquettes de frein fictives",
  reference: "DEMO-FREIN-01",
  quantity: 1,
  unit_price: 42,
  sale_price: 67.2,
  discount_rate: 0,
});

function orderedDemo() {
  let data = partsDemoAction(makePartsDemo(now), "request_action", "request-demo-1", { action: "validate" }, now, tasks);
  data = partsDemoAction(data, "order_save", null, { supplier_id: "supplier-1", delivery_fee: 5, expected_date: "2026-12-22", notes: "Essai fictif", lines: [requestLine("request-demo-1")] }, now, tasks);
  const order = data.orders.find((o) => !["order-demo-1"].includes(o.id))!;
  data = partsDemoAction(data, "order_status", order.id, { status: "Commandée" }, now, tasks);
  return { data, order };
}

describe("Pièces, prix et fournisseurs", () => {
  it("calcule le prix manuel, le coefficient et le taux de marque sans modifier l’achat", () => {
    const part = makePartsDemo(now).parts[0]!;
    expect(partSalePrice({ ...part, sale_method: "manual", sale_price: 80 }, [])).toBe(80);
    expect(partSalePrice({ ...part, sale_method: "coefficient", coefficient: 1.5 }, [])).toBe(63);
    expect(partSalePrice({ ...part, sale_method: "margin", margin_rate: 25 }, [])).toBe(56);
    expect(part.purchase_price).toBe(42);
  });

  it("applique la règle la plus précise à sa date, sans effet rétroactif", () => {
    const part = makePartsDemo(now).parts[0]!;
    const rule: PartPriceRule = {
      id: "r1", label: "Assurance freinage", category: "Freinage", supplier_id: part.supplier_id,
      audience: "Assurance", method: "margin", value: 40, active: true,
      effective_from: "2026-12-20", created_at: now,
    };
    expect(partSalePrice(part, [rule], "Assurance", "2026-12-19")).toBe(67.2);
    expect(partSalePrice(part, [rule], "Assurance", "2026-12-20")).toBe(70);
    expect(partSalePrice(part, [rule], "Particulier", "2026-12-20")).toBe(67.2);
  });

  it("distingue le taux de marge du taux de marque", () => {
    expect(partMargins(50, 80)).toEqual({ amount: 30, margin_rate: 60, markup_rate: 37.5 });
    expect(partMargins(0, 0)).toEqual({ amount: 0, margin_rate: null, markup_rate: null });
  });

  it("compare deux fournisseurs sur la même référence par prix puis délai", () => {
    const data = makePartsDemo(now);
    const offers = compareSuppliers(data.parts, data.suppliers, "OEM-DEMO-FREIN-01");
    expect(offers).toHaveLength(2);
    expect(offers[0]?.part.id).toBe("part-2");
    expect(offers[0]?.part.purchase_price).toBe(38);
  });

  it("calcule le total achat avec remise et livraison, séparé de la marge", () => {
    const data = makePartsDemo(now);
    const line = { ...data.lines[0]!, quantity: 2, unit_price: 100, sale_price: 160, discount_rate: 10 };
    expect(orderTotals([line], 10)).toEqual({ purchase: 190, sale: 320, margin: 130 });
  });

  it("signale une commande en retard sans changer son statut enregistré", () => {
    const order = { ...makePartsDemo(now).orders[0]!, expected_date: "2026-12-18" };
    expect(effectiveOrderStatus(order, "2026-12-19")).toBe("En retard");
    expect(order.status).toBe("Commandée");
  });
});

describe("Stock et parcours de demande", () => {
  it("distingue stock physique, réservé, disponible, commandé et valeur HT", () => {
    const data = makePartsDemo(now);
    const stock = stockRows(data.parts, data.movements, data.orders, data.lines);
    expect(stock["part-1"]).toMatchObject({ on_hand: 5, reserved: 0, available: 5, value: 210 });
    expect(stock["part-3"]).toMatchObject({ on_hand: 0, ordered: 2, available: 0 });
  });

  it("réserve une demande validée sans diminuer le stock physique", () => {
    let data = partsDemoAction(makePartsDemo(now), "request_action", "request-demo-1", { action: "validate" }, now, tasks);
    data = partsDemoAction(data, "request_action", "request-demo-1", { action: "reserve" }, now, tasks);
    const stock = stockRows(data.parts, data.movements, data.orders, data.lines)["part-1"]!;
    expect(stock).toMatchObject({ on_hand: 5, reserved: 1, available: 4 });
    expect(data.requests.find((r) => r.id === "request-demo-1")?.status).toBe("Réservée");
  });

  it("refuse une réservation supérieure au disponible", () => {
    let data = makePartsDemo(now);
    data.requests[0]!.quantity = 20;
    data = partsDemoAction(data, "request_action", "request-demo-1", { action: "validate" }, now, tasks);
    expect(() => partsDemoAction(data, "request_action", "request-demo-1", { action: "reserve" }, now, tasks)).toThrow("Stock disponible insuffisant");
  });

  it("transforme une demande validée en commande puis la réceptionne et la consomme une fois", () => {
    let { data, order } = orderedDemo();
    expect(data.requests.find((r) => r.id === "request-demo-1")?.status).toBe("Commandée");
    const line = data.lines.find((l) => l.order_id === order.id)!;
    data = partsDemoAction(data, "receipt_save", line.id, { quantity: 1, actual_unit_price: 43, reference_checked: true, quantity_checked: true, conforming: true, operation_key: "receipt-test" }, now, tasks);
    let stock = stockRows(data.parts, data.movements, data.orders, data.lines)["part-1"]!;
    expect(stock).toMatchObject({ on_hand: 6, reserved: 1, available: 5 });
    expect(data.requests.find((r) => r.id === "request-demo-1")?.status).toBe("Reçue");
    data = partsDemoAction(data, "request_action", "request-demo-1", { action: "consume", operation_key: "consume-test" }, now, tasks);
    stock = stockRows(data.parts, data.movements, data.orders, data.lines)["part-1"]!;
    expect(stock).toMatchObject({ on_hand: 5, reserved: 0, available: 5 });
    expect(data.requests.find((r) => r.id === "request-demo-1")?.status).toBe("Utilisée");
    expect(data.movements.find((m) => m.operation_key === "consume-test:consumption")?.case_id).toBe("demo-1");
  });

  it("ignore une réception répétée avec la même clé et refuse de dépasser la commande", () => {
    let { data, order } = orderedDemo();
    const line = data.lines.find((l) => l.order_id === order.id)!;
    const receipt = { quantity: 1, actual_unit_price: 42, reference_checked: true, quantity_checked: true, conforming: true, operation_key: "same-receipt" };
    data = partsDemoAction(data, "receipt_save", line.id, receipt, now, tasks);
    const count = data.movements.length;
    data = partsDemoAction(data, "receipt_save", line.id, receipt, now, tasks);
    expect(data.movements).toHaveLength(count);
    expect(() => partsDemoAction(data, "receipt_save", line.id, { ...receipt, operation_key: "other", quantity: 2 }, now, tasks)).toThrow("Quantité reçue invalide");
  });

  it("ne soustrait pas deux fois les retours des quantités encore attendues", () => {
    const data = makePartsDemo(now);
    data.lines[0]!.quantity = 3;
    data.lines[0]!.received_quantity = 2;
    data.lines[0]!.returned_quantity = 1;
    data.orders[0]!.status = "Commandée";
    expect(stockRows(data.parts, data.movements, data.orders, data.lines)["part-3"]?.ordered).toBe(1);
  });

  it("enregistre un retour de stock général sans double sortie pour la même opération", () => {
    let data = makePartsDemo(now);
    const line = data.lines[0]!;
    data.orders[0]!.status = "Expédiée";
    data = partsDemoAction(data, "receipt_save", line.id, { quantity: 2, actual_unit_price: 180, reference_checked: true, quantity_checked: true, conforming: true, operation_key: "receipt-return" }, now, tasks);
    const returned = { quantity: 1, note: "Pièce fictive non conforme", operation_key: "return-test" };
    data = partsDemoAction(data, "return_save", line.id, returned, now, tasks);
    const count = data.movements.length;
    data = partsDemoAction(data, "return_save", line.id, returned, now, tasks);
    expect(data.movements).toHaveLength(count);
    expect(stockRows(data.parts, data.movements, data.orders, data.lines)["part-3"]?.on_hand).toBe(1);
    expect(data.orders[0]?.status).toBe("Retournée");
  });

  it("génère un bon de commande PDF multipage avec le total achat et sans prix de vente fournisseur", async () => {
    const data = makePartsDemo(now);
    const lines = Array.from({ length: 40 }, (_, index) => ({ ...data.lines[0]!, id: `pdf-${index}`, description: `Pièce fictive ${index}` }));
    const pdf = await createPurchaseOrderDocument(data.orders[0]!, lines, data.suppliers[0]!, { ...company, siret: "00000000000000" });
    expect(pdf.getNumberOfPages()).toBeGreaterThan(1);
    const output = pdf.output();
    expect(output).toContain("BC-DEMO-0001");
    expect(output).toContain("14 408,00");
    expect(output).not.toContain("Prix de vente");
  });
});
