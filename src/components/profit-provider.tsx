import { isAdmin } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { createContext, useContext, useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useWorkshop } from "./workshop-provider";
import { useQuotes } from "./quotes-provider";
import { useParts } from "./parts-provider";
import {
  buildReport, emptyReport, makeProfitDemo, profitDemoAction, validateFixedCost, validateLaborCost, validateObjective,
  type FixedCost, type LaborCost, type Objective, type Payment, type ProfitAction, type ProfitDemo, type ProfitPayload, type Report,
} from "@/lib/profitability";
import type { Invoice, Quote } from "@/lib/quotes";

type ProfitContext = {
  /** Rentabilité et objectifs : démonstration fictive ou responsable uniquement. */
  allowed: boolean;
  laborCosts: LaborCost[];
  fixedCosts: FixedCost[];
  objectives: Objective[];
  demoPayments: Payment[];
  demoInvoices: Invoice[];
  demoQuotes: Quote[];
  loading: boolean;
  error: boolean;
  busy: boolean;
  retry: () => void;
  act: (action: ProfitAction, id: string | null, payload: ProfitPayload, silent?: boolean) => Promise<void>;
};
const Ctx = createContext<ProfitContext | null>(null);

export function ProfitProvider({ children }: { children: ReactNode }) {
  const w = useWorkshop();
  const quotes = useQuotes();
  const qc = useQueryClient();
  const [demo, setDemo] = useState<ProfitDemo>(() =>
    DEMO_BUILD
      ? makeProfitDemo(w.data.cases, w.data.tasks)
      : { laborCosts: [], fixedCosts: [], payments: [], objectives: [], invoices: [], quotes: [] },
  );
  const allowed = DEMO_BUILD || isAdmin(w.role);
  const demoInvoices = [...quotes.demoInvoices, ...demo.invoices];
  const q = useQuery({
    queryKey: ["profit", "settings", w.user?.id],
    enabled: !DEMO_BUILD && !!w.user && isAdmin(w.role),
    retry: 1,
    queryFn: async ({ signal }) => {
      const [labor, fixed, objectives] = await Promise.all([
        supabase.from("labor_costs").select("*").order("created_at", { ascending: false }).limit(1000).abortSignal(signal),
        supabase.from("fixed_costs").select("*").order("created_at", { ascending: false }).limit(1000).abortSignal(signal),
        supabase.from("objectives").select("*").order("created_at", { ascending: false }).limit(1000).abortSignal(signal),
      ]);
      if (labor.error) throw labor.error;
      if (fixed.error) throw fixed.error;
      if (objectives.error) throw objectives.error;
      return { laborCosts: labor.data as LaborCost[], fixedCosts: fixed.data as FixedCost[], objectives: objectives.data as unknown as Objective[] };
    },
  });
  const m = useMutation({
    mutationFn: async ({ action, id, p }: { action: ProfitAction; id: string | null; p: ProfitPayload; silent: boolean }) => {
      if (DEMO_BUILD) {
        setDemo((s) => profitDemoAction(s, action, id, p, new Date().toISOString(), demoInvoices));
        return;
      }
      const r =
        action === "labor_cost" ? await supabase.rpc("save_labor_cost", { p_data: validateLaborCost(p) })
        : action === "fixed_cost" ? await supabase.rpc("save_fixed_cost", { p_id: null as never, p_data: validateFixedCost(p) })
        : action === "fixed_cost_end" ? await supabase.rpc("save_fixed_cost", { p_id: id!, p_data: p as never })
        : action === "payment" ? await supabase.rpc("save_invoice_payment", { p_data: p as never })
        : await supabase.rpc("save_objective", { p_data: validateObjective(p) });
      if (r.error) throw Error(r.error.message);
      await qc.invalidateQueries({ queryKey: ["profit"] });
      if (action === "payment") await qc.invalidateQueries({ queryKey: ["billing"] });
    },
    onSuccess: (_r, { action, silent }) => {
      if (silent) return;
      toast.success({
        labor_cost: "Coût horaire ajouté à l’historique", fixed_cost: "Charge fixe enregistrée", fixed_cost_end: "Charge fixe mise à jour",
        payment: "Règlement enregistré", objective: "Objectif enregistré",
      }[action]);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "L’enregistrement a échoué"),
  });
  return (
    <Ctx.Provider value={{
      allowed,
      laborCosts: DEMO_BUILD ? demo.laborCosts : (q.data?.laborCosts ?? []),
      fixedCosts: DEMO_BUILD ? demo.fixedCosts : (q.data?.fixedCosts ?? []),
      objectives: DEMO_BUILD ? demo.objectives : (q.data?.objectives ?? []),
      demoPayments: demo.payments,
      demoInvoices,
      demoQuotes: [...quotes.demoQuotes, ...demo.quotes],
      loading: !DEMO_BUILD && q.isLoading,
      error: !DEMO_BUILD && q.isError,
      busy: m.isPending,
      retry: () => void q.refetch(),
      act: (action, id, payload, silent = false) => m.mutateAsync({ action, id, p: payload, silent }),
    }}>
      {children}
    </Ctx.Provider>
  );
}
export function useProfit() {
  const value = useContext(Ctx);
  if (!value) throw Error("Rentabilité indisponible");
  return value;
}

/** Chiffres de la période : calculés par Lovable Cloud pour les données réelles, par les mêmes règles en démonstration. */
export function useProfitReport(from: string, to: string): { report: Report; loading: boolean; error: boolean; retry: () => void } {
  const w = useWorkshop();
  const p = useProfit();
  const quotes = useQuotes();
  const parts = useParts();
  const q = useQuery({
    queryKey: ["profit", "report", w.user?.id, from, to],
    enabled: !DEMO_BUILD && !!w.user && isAdmin(w.role),
    placeholderData: keepPreviousData,
    retry: 1,
    queryFn: async ({ signal }) => {
      const r = await supabase.rpc("profitability_report", { p_from: from, p_to: to }).abortSignal(signal);
      if (r.error) throw Error(r.error.message);
      return r.data as unknown as Report;
    },
  });
  if (DEMO_BUILD) {
    const report = buildReport({
      cases: w.data.cases, tasks: w.data.tasks, invoices: p.demoInvoices, quotes: p.demoQuotes, movements: parts.demoData.movements,
      payments: p.demoPayments, laborCosts: p.laborCosts, rates: quotes.rates, absences: w.data.absences,
      technicianIds: ["person-1", "person-2"], from, to, nowMs: Date.now(),
    });
    return { report, loading: false, error: false, retry: () => undefined };
  }
  return { report: q.data ?? emptyReport, loading: q.isLoading, error: q.isError, retry: () => void q.refetch() };
}
