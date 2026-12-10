import { createContext, useContext, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useWorkshop } from "./workshop-provider";
import {
  makeQuoteDemo,
  quoteDemo,
  validateQuote,
  type Invoice,
  type Quote,
  type QuoteInput,
  type QuoteState,
} from "@/lib/quotes";

type Action = "save" | "accept" | "refuse" | "send" | "invoice";
const Ctx = createContext<null | {
  quotes: Quote[];
  invoices: Invoice[];
  loading: boolean;
  error: boolean;
  allowed: boolean;
  busy: boolean;
  act: (
    a: Action,
    id: string | null,
    p?: Partial<QuoteInput> & { method?: string },
  ) => Promise<void>;
}>(null);

export function QuotesProvider({ children }: { children: ReactNode }) {
  const w = useWorkshop(),
    qc = useQueryClient();
  const [demo, setDemo] = useState<QuoteState>(() => makeQuoteDemo(w.data.cases));
  const allowed = w.demo || w.role === "accueil" || w.role === "responsable";
  const q = useQuery({
    queryKey: ["quotes", w.user?.id],
    enabled: !w.demo && !!w.user && allowed,
    queryFn: async ({ signal }) => {
      const [a, b] = await Promise.all([
        supabase
          .from("quotes")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(500)
          .abortSignal(signal),
        supabase
          .from("invoices")
          .select("*")
          .order("issued_at", { ascending: false })
          .limit(500)
          .abortSignal(signal),
      ]);
      if (a.error) throw a.error;
      if (b.error) throw b.error;
      return { quotes: a.data as unknown as Quote[], invoices: b.data as unknown as Invoice[] };
    },
  });
  const m = useMutation({
    mutationFn: async ({
      a,
      id,
      p,
    }: {
      a: Action;
      id: string | null;
      p: Partial<QuoteInput> & { method?: string };
    }) => {
      if (a === "save") validateQuote(p as QuoteInput);
      const now = new Date().toISOString();
      if (w.demo) {
        const next = quoteDemo(demo, a, id, p, now, w.data.cases);
        setDemo(next);
        if (a === "accept") {
          const quote = next.quotes.find((x) => x.id === id)!;
          await w.action("quote", quote.case_id, {
            reference: quote.number,
            method: p.method!,
            notify: "1",
          });
        }
        return;
      }
      const { error } = await supabase.rpc("quote_action", {
        p_action: a,
        p_id: id as string,
        p_data: p as never,
      });
      if (error) throw Error(error.message);
      await qc.invalidateQueries({ queryKey: ["quotes"] });
      if (a !== "save") await qc.invalidateQueries({ queryKey: ["atelier"] });
    },
    onSuccess: (_, { a }) =>
      toast.success(
        {
          save: "Devis enregistré",
          accept: "Devis accepté · démarrage des travaux notifié",
          refuse: "Devis marqué refusé",
          send: "Envoi au client enregistré (mode test, aucun e-mail réel)",
          invoice: "Facture créée",
        }[a],
      ),
    onError: (e) => toast.error(e instanceof Error ? e.message : "L’action a échoué"),
  });
  return (
    <Ctx.Provider
      value={{
        quotes: w.demo ? demo.quotes : (q.data?.quotes ?? []),
        invoices: w.demo ? demo.invoices : (q.data?.invoices ?? []),
        loading: !w.demo && q.isLoading,
        error: !w.demo && q.isError,
        allowed,
        busy: m.isPending,
        act: (a, id, p = {}) => m.mutateAsync({ a, id, p }),
      }}
    >
      {children}
    </Ctx.Provider>
  );
}
export function useQuotes() {
  const v = useContext(Ctx);
  if (!v) throw Error("Devis indisponibles");
  return v;
}
