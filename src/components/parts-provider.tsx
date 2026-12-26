import { isOffice } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { createContext, useContext, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useWorkshop } from "./workshop-provider";
import {
  makePartsDemo,
  partsDemoAction,
  stockRows,
  type Part,
  type PartCatalog,
  type PartPayload,
  type PartPriceRule,
  type PartsData,
  type Supplier,
} from "@/lib/parts";

type PartsContext = {
  demoData: PartsData;
  suppliers: Supplier[];
  parts: Part[];
  rules: PartPriceRule[];
  catalog: PartCatalog[];
  loading: boolean;
  error: boolean;
  busy: boolean;
  allowed: boolean;
  retry: () => void;
  act: (action: string, id: string | null, payload?: PartPayload) => Promise<string>;
};
const Ctx = createContext<PartsContext | null>(null);
const emptyData: PartsData = { suppliers: [], parts: [], rules: [], requests: [], orders: [], lines: [], movements: [] };

export function PartsProvider({ children }: { children: ReactNode }) {
  const w = useWorkshop();
  const qc = useQueryClient();
  const [demoData, setDemoData] = useState<PartsData>(() => (DEMO_BUILD ? makePartsDemo() : emptyData));
  const office = DEMO_BUILD || isOffice(w.role);
  const allowed = DEMO_BUILD || !!w.role;

  const q = useQuery({
    queryKey: ["parts", "lookups", w.user?.id, w.role],
    enabled: !DEMO_BUILD && !!w.user && allowed,
    retry: 1,
    queryFn: async ({ signal }) => {
      if (!office) {
        const catalog: PartCatalog[] = [];
        for (let offset = 0; ; offset += 200) {
          const r = await supabase.from("part_catalog").select("*").order("sku").range(offset, offset + 199).abortSignal(signal);
          if (r.error) throw r.error;
          catalog.push(...((r.data ?? []) as PartCatalog[]));
          if ((r.data?.length ?? 0) < 200) break;
        }
        return { suppliers: [] as Supplier[], parts: [] as Part[], rules: [] as PartPriceRule[], catalog };
      }
      const suppliers: Supplier[] = [];
      const parts: Part[] = [];
      const rules: PartPriceRule[] = [];
      const stock: { part_id: string; on_hand: number; reserved: number }[] = [];
      for (let offset = 0; ; offset += 200) {
        const r = await supabase.from("suppliers").select("*").order("name").range(offset, offset + 199).abortSignal(signal);
        if (r.error) throw r.error;
        suppliers.push(...((r.data ?? []) as Supplier[]));
        if ((r.data?.length ?? 0) < 200) break;
      }
      for (let offset = 0; ; offset += 200) {
        const r = await supabase.from("parts").select("*").order("sku").range(offset, offset + 199).abortSignal(signal);
        if (r.error) throw r.error;
        parts.push(...((r.data ?? []) as Part[]));
        if ((r.data?.length ?? 0) < 200) break;
      }
      for (let offset = 0; ; offset += 200) {
        const r = await supabase.from("part_price_rules").select("*").order("created_at", { ascending: false }).range(offset, offset + 199).abortSignal(signal);
        if (r.error) throw r.error;
        rules.push(...((r.data ?? []) as PartPriceRule[]));
        if ((r.data?.length ?? 0) < 200) break;
      }
      for (let offset = 0; ; offset += 200) {
        const r = await supabase.from("part_stock").select("part_id,on_hand,reserved").range(offset, offset + 199).abortSignal(signal);
        if (r.error) throw r.error;
        stock.push(...((r.data ?? []) as unknown as { part_id: string; on_hand: number; reserved: number }[]));
        if ((r.data?.length ?? 0) < 200) break;
      }
      const catalog = parts.map((part): PartCatalog => {
        const current = stock.find((s) => s.part_id === part.id);
        return {
          id: part.id, sku: part.sku, name: part.name, category: part.category,
          oem_reference: part.oem_reference, aftermarket_reference: part.aftermarket_reference,
          location: part.location, active: part.active, on_hand: current?.on_hand ?? 0,
          reserved: current?.reserved ?? 0, available: (current?.on_hand ?? 0) - (current?.reserved ?? 0),
        };
      });
      return { suppliers, parts, rules, catalog };
    },
  });

  const mutation = useMutation({
    mutationFn: async ({ action, id, p }: { action: string; id: string | null; p: PartPayload }) => {
      const now = new Date().toISOString();
      if (DEMO_BUILD) {
        const next = partsDemoAction(demoData, action, id, p, now, w.data.tasks);
        setDemoData(next);
        if (action === "request_save") {
          const task = w.data.tasks.find((t) => t.id === p["task_id"]);
          const designation = typeof p["designation"] === "string" ? p["designation"] : "Pièce";
          if (task && p["blocking"] === true) {
            await w.action("task_status", task.id, {
              status: "En attente de pièces", part: designation,
              delivery_date: task.delivery_date ?? "", notes: task.notes,
            });
          }
          if (task) await w.action("part_notice", task.case_id, { title: `Demande de pièce à valider · ${designation}` });
        }
        if (action === "request_action") {
          const request = next.requests.find((r) => r.id === id);
          const task = w.data.tasks.find((t) => t.id === request?.task_id);
          if (request && task) await w.action("part_notice", task.case_id, {
            title: `Demande de pièce · ${request.status} · ${request.designation}`,
            recipient_id: request.requested_by,
          });
        }
        return id ?? `${action}-${now}`;
      }

      let result: string | null = null;
      if (action === "supplier_save") {
        const r = await supabase.rpc("save_supplier", { p_id: id as string, p_data: p as never });
        if (r.error) throw r.error;
        result = r.data;
      } else if (action === "part_save") {
        const r = await supabase.rpc("save_part", { p_id: id as string, p_data: p as never });
        if (r.error) throw r.error;
        result = r.data;
      } else if (action === "price_rule_save") {
        const r = await supabase.rpc("save_part_price_rule", { p_data: p as never });
        if (r.error) throw r.error;
        result = r.data;
      } else if (action === "request_save") {
        const r = await supabase.rpc("save_part_request", { p_data: p as never });
        if (r.error) throw r.error;
        result = r.data;
      } else if (action === "request_action") {
        const r = await supabase.rpc("part_request_action", { p_id: id!, p_action: String(p["action"] ?? ""), p_data: p as never });
        if (r.error) throw r.error;
        result = r.data;
      } else if (action === "request_link") {
        const r = await supabase.rpc("link_part_request", { p_id: id!, p_data: p as never });
        if (r.error) throw r.error;
        result = r.data;
      } else if (action === "order_save") {
        const r = await supabase.rpc("create_purchase_order", { p_data: p as never });
        if (r.error) throw r.error;
        result = r.data;
      } else if (action === "order_status") {
        const r = await supabase.rpc("update_purchase_order", { p_id: id!, p_data: p as never });
        if (r.error) throw r.error;
        result = r.data;
      } else if (action === "receipt_save") {
        const r = await supabase.rpc("receive_order_line", { p_id: id!, p_data: p as never });
        if (r.error) throw r.error;
        result = r.data;
      } else if (action === "return_save") {
        const r = await supabase.rpc("return_order_line", { p_id: id!, p_data: p as never });
        if (r.error) throw r.error;
        result = r.data;
      } else if (action === "stock_adjust") {
        const r = await supabase.rpc("adjust_stock", { p_id: id!, p_data: p as never });
        if (r.error) throw r.error;
        result = r.data;
      } else throw Error("Action inconnue");
      return result ?? id ?? "";
    },
    onSuccess: async (_result, { action }) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["parts"] }),
        qc.invalidateQueries({ queryKey: ["atelier"] }),
        qc.invalidateQueries({ queryKey: ["case-search"] }),
        qc.invalidateQueries({ queryKey: ["profit"] }),
      ]);
      const labels: Record<string, string> = {
        supplier_save: "Fournisseur enregistré", part_save: "Pièce enregistrée",
        price_rule_save: "Règle de prix ajoutée à l’historique", request_save: "Demande envoyée pour validation",
        request_action: "Demande mise à jour", request_link: "Référence associée à la demande", order_save: "Commande créée à l’état « À commander »",
        order_status: "Commande mise à jour", receipt_save: "Réception enregistrée · stock et réservation mis à jour",
        return_save: "Retour enregistré · stock mis à jour une seule fois", stock_adjust: "Stock ajusté",
      };
      toast.success(labels[action] ?? "Enregistrement effectué");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "L’opération a échoué"),
  });

  const demoStock = stockRows(demoData.parts, demoData.movements, demoData.orders, demoData.lines);
  const demoCatalog = demoData.parts.map((part): PartCatalog => ({
    id: part.id, sku: part.sku, name: part.name, category: part.category,
    oem_reference: part.oem_reference, aftermarket_reference: part.aftermarket_reference,
    location: part.location, active: part.active, on_hand: demoStock[part.id]?.on_hand ?? 0,
    reserved: demoStock[part.id]?.reserved ?? 0, available: demoStock[part.id]?.available ?? 0,
  }));
  return (
    <Ctx.Provider value={{
      demoData,
      suppliers: DEMO_BUILD ? demoData.suppliers : (q.data?.suppliers ?? []),
      parts: DEMO_BUILD ? demoData.parts : (q.data?.parts ?? []),
      rules: DEMO_BUILD ? demoData.rules : (q.data?.rules ?? []),
      catalog: DEMO_BUILD ? demoCatalog : (q.data?.catalog ?? []),
      loading: !DEMO_BUILD && q.isLoading,
      error: !DEMO_BUILD && q.isError,
      busy: mutation.isPending,
      allowed,
      retry: () => void q.refetch(),
      act: (action, id, payload = {}) => mutation.mutateAsync({ action, id, p: payload }),
    }}>
      {children}
    </Ctx.Provider>
  );
}

export function useParts() {
  const value = useContext(Ctx);
  if (!value) throw Error("Pièces et fournisseurs indisponibles");
  return value;
}
