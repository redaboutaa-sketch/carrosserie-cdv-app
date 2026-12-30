import { isBilling, isOffice } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { createContext, useContext, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { sendQuoteEmail } from "@/lib/quote-email.functions";
import { finalizeQuoteDocument } from "@/lib/quote-final.functions";
import { refreshQuoteSignature } from "@/lib/signature.functions";
import { useWorkshop } from "./workshop-provider";
import {
  company as demoLegalCompany,
  companyMissingFields,
  companySchema,
  draftDemo,
  makeQuoteDemo,
  quoteDemo,
  validateQuote,
  type CompanyInfo,
  type DraftAction,
  type InvoiceDraft,
  type Invoice,
  type Quote,
  type QuoteAction as Action,
  type QuotePayload,
  type QuoteInput,
  type QuoteState,
} from "@/lib/quotes";
import type { ExpertiseReport, SavedExpertise } from "@/lib/expertise";
import { makeRateDemo, rateDemo, validateRate, type RateInput, type ServiceRate } from "@/lib/rates";

const fictitiousDemoCompany: CompanyInfo = {
  ...demoLegalCompany,
  legal_form: "Démonstration · sans valeur légale",
  capital: "Démonstration",
  siret: "00000000000000",
  vat_number: "DÉMONSTRATION",
  insurance: "Assurance fictive de démonstration",
};
const Ctx = createContext<null | {
  /** Démonstration uniquement : les listes réelles sont paginées côté serveur par la page Devis. */
  demoQuotes: Quote[];
  demoInvoices: Invoice[];
  demoDrafts: InvoiceDraft[];
  /** Rapports d’expertise validés pendant la démonstration (jamais enregistrés). */
  demoExpertises: SavedExpertise[];
  addDemoExpertise: (caseId: string, fileName: string, data: ExpertiseReport) => void;
  /** Factures brouillon : renvoie l’identifiant du brouillon, ou de la facture après émission. */
  actDraft: (a: DraftAction, id: string | null, p?: Partial<QuoteInput>) => Promise<string>;
  rates: ServiceRate[];
  saveRate: (input: RateInput) => Promise<void>;
  savingRate: boolean;
  loading: boolean;
  error: boolean;
  allowed: boolean;
  /** Création, modification, envoi, accord et facturation : service administratif et administrateur. */
  canWrite: boolean;
  busy: boolean;
  company: CompanyInfo;
  missingCompanyFields: string[];
  saveCompany: (info: CompanyInfo) => Promise<void>;
  savingCompany: boolean;
  act: (a: Action, id: string | null, p?: QuotePayload) => Promise<string | null>;
}>(null);

export function QuotesProvider({ children }: { children: ReactNode }) {
  const w = useWorkshop();
  const qc = useQueryClient();
  const runSendQuote = useServerFn(sendQuoteEmail);
  const runFinalize = useServerFn(finalizeQuoteDocument);
  const refreshSignature = useServerFn(refreshQuoteSignature);
  const [demo, setDemo] = useState<QuoteState>(() =>
    DEMO_BUILD ? makeQuoteDemo(w.data.cases) : { quotes: [], invoices: [], seq: { quote: 0, invoice: 0 } },
  );
  const [demoExpertises, setDemoExpertises] = useState<SavedExpertise[]>([]);
  const [demoRates, setDemoRates] = useState<ServiceRate[]>(() => (DEMO_BUILD ? makeRateDemo() : []));
  const allowed = DEMO_BUILD || isOffice(w.role);
  const q = useQuery({
    queryKey: ["quotes", "settings", w.user?.id],
    enabled: !DEMO_BUILD && !!w.user && allowed,
    queryFn: async ({ signal }) => {
      const [r, c] = await Promise.all([
        supabase.from("service_rates").select("*").order("created_at", { ascending: false }).limit(1000).abortSignal(signal),
        supabase.from("company_settings").select("*").eq("id", 1).abortSignal(signal).single(),
      ]);
      if (r.error) throw r.error;
      if (c.error) throw c.error;
      return { rates: r.data as unknown as ServiceRate[], company: companySchema.parse(c.data) };
    },
  });
  const m = useMutation({
    mutationFn: async ({ a, id, p }: { a: Action; id: string | null; p: QuotePayload }) => {
      if (a === "save") validateQuote(p as QuoteInput);
      const now = new Date().toISOString();
      if (DEMO_BUILD) {
        const next = quoteDemo(demo, a, id, p, now, w.data.cases);
        setDemo(next);
        const quote = next.quotes.find((x) => x.id === id) ?? next.quotes[0]!;
        const state = { accept: "accepte", refuse: "refuse", cancel: "annule", revise: "brouillon", send: "envoye", save: "brouillon", finalize: "finalise" }[a as string];
        if (state && !(a === "send" && quote.status !== "Envoyé")) await w.action("quote", quote.case_id, { state, reference: quote.number, ...(p.method ? { method: p.method } : {}) });
        return { id: a === "revise" ? next.quotes[0]!.id : quote.id };
      }
      if (a === "finalize") {
        const done = await runFinalize({ data: { quoteId: id!, key: p.key ?? "" } });
        await Promise.all([qc.invalidateQueries({ queryKey: ["quotes"] }), qc.invalidateQueries({ queryKey: ["atelier"] })]);
        if (!done.ok) throw Error(done.message);
        return { id };
      }
      if (a === "send") {
        const emailResult = await runSendQuote({ data: { quoteId: id! } });
        await qc.invalidateQueries({ queryKey: ["quotes"] });
        await qc.invalidateQueries({ queryKey: ["atelier"] });
        return { emailResult };
      }
      const { data, error } = await supabase.rpc("quote_action", {
        p_action: a,
        p_id: id as string,
        p_data: p as never,
      });
      if (error) throw Error(error.message);
      // Un devis clos ou remplacé révoque son lien de signature ; à défaut, le contrôle périodique s’en charge.
      if (id && ["accept", "refuse", "cancel", "revise"].includes(a)) void refreshSignature({ data: { quoteId: id } }).catch(() => undefined);
      await qc.invalidateQueries({ queryKey: ["quotes"] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
      await qc.invalidateQueries({ queryKey: ["atelier"] });
      await qc.invalidateQueries({ queryKey: ["case-search"] });
      // Une facture ou un accord change immédiatement le facturé et le prévisionnel de la rentabilité.
      if (a !== "save") await qc.invalidateQueries({ queryKey: ["profit"] });
      return { id: data };
    },
    onSuccess: (result, { a }) => {
      if (a === "send") {
        if (DEMO_BUILD) {
          toast.success("Mode test : envoi simulé, aucun e-mail réel envoyé.");
          return;
        }
        const email = "emailResult" in result ? result.emailResult : undefined;
        if (email?.status === "sent") toast.success(email.message);
        else toast.warning(email?.message ?? "L’envoi n’a pas abouti ; le PDF reste téléchargeable.");
        return;
      }
      toast.success(
        {
          save: "Devis enregistré",
          finalize: "Devis finalisé · son PDF est figé et conservé",
          accept: "Accord du client enregistré",
          external: "Devis externe enregistré avec l’accord du client",
          cancel: "Devis annulé",
          revise: "Nouvelle version en brouillon · l’accord du client sera à redemander",
          refuse: "Refus du client enregistré",
          invoice: "Facture créée ou facture existante retrouvée, sans doublon",
          send: "",
        }[a],
      );
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "L’action a échoué"),
  });
  const draftMutation = useMutation({
    mutationFn: async ({ a, id, p }: { a: DraftAction; id: string | null; p: Partial<QuoteInput> }) => {
      if (a === "save") validateQuote(p as QuoteInput);
      if (DEMO_BUILD) {
        const next = draftDemo(demo, a, id, p, new Date().toISOString(), w.data.cases);
        setDemo(next.state);
        return next.id;
      }
      const { data, error } = await supabase.rpc("invoice_draft_action", { p_action: a, p_id: id as string, p_data: p as never });
      if (error) throw Error(error.message);
      await qc.invalidateQueries({ queryKey: ["quotes"] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
      await qc.invalidateQueries({ queryKey: ["atelier"] });
      await qc.invalidateQueries({ queryKey: ["case-search"] });
      if (a === "issue") await qc.invalidateQueries({ queryKey: ["profit"] });
      return data as string;
    },
    onSuccess: (_id, { a }) =>
      toast.success(
        {
          from_quote: "Facture brouillon prête · modifiable avant émission",
          save: "Brouillon de facture enregistré",
          delete: "Brouillon de facture supprimé",
          issue: "Facture émise · elle n’est plus modifiable",
        }[a],
      ),
    onError: (e) => toast.error(e instanceof Error ? e.message : "L’action a échoué"),
  });
  const companyMutation = useMutation({
    mutationFn: async (info: CompanyInfo) => {
      const parsed = companySchema.parse(info);
      if (parsed.siret && !/^\d{14}$/.test(parsed.siret)) throw Error("Le SIRET doit contenir exactement 14 chiffres");
      if (DEMO_BUILD) throw Error("Passez aux dossiers réels avec le compte responsable pour modifier ces informations");
      const { error } = await supabase.rpc("save_company_settings", { p_data: parsed });
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["quotes"] });
    },
    onSuccess: () => toast.success("Informations de l’entreprise enregistrées"),
    onError: (e) => toast.error(e instanceof Error ? e.message : "L’enregistrement a échoué"),
  });
  const rateMutation = useMutation({
    mutationFn: async (input: RateInput) => {
      const parsed = validateRate(input);
      if (DEMO_BUILD) {
        setDemoRates((rows) => rateDemo(rows, parsed, new Date().toISOString(), "demo"));
        return;
      }
      const { error } = await supabase.rpc("save_service_rate", { p_data: parsed });
      if (error) throw Error(error.message);
      await qc.invalidateQueries({ queryKey: ["quotes", "settings"] });
    },
    onSuccess: () =>
      toast.success(DEMO_BUILD ? "Tarif enregistré dans la démonstration" : "Tarif enregistré · les devis et factures existants restent inchangés"),
    onError: (e) => toast.error(e instanceof Error ? e.message : "L’enregistrement a échoué"),
  });
  const currentCompany = DEMO_BUILD ? fictitiousDemoCompany : (q.data?.company ?? demoLegalCompany);
  return (
    <Ctx.Provider
      value={{
        demoQuotes: demo.quotes,
        demoInvoices: demo.invoices,
        demoDrafts: demo.drafts ?? [],
        demoExpertises,
        addDemoExpertise: (caseId, fileName, data) =>
          setDemoExpertises((rows) => [
            ...rows,
            {
              id: `expertise-${rows.length + 1}`,
              case_id: caseId,
              kind: rows.some((r) => r.case_id === caseId) ? "Complémentaire" : "Initial",
              file_path: "",
              file_name: fileName,
              data,
              created_at: new Date().toISOString(),
            },
          ]),
        actDraft: (a, id, p = {}) => draftMutation.mutateAsync({ a, id, p }),
        rates: DEMO_BUILD ? demoRates : (q.data?.rates ?? []),
        saveRate: (input) => rateMutation.mutateAsync(input),
        savingRate: rateMutation.isPending,
        loading: !DEMO_BUILD && q.isLoading,
        error: !DEMO_BUILD && q.isError,
        allowed,
        canWrite: DEMO_BUILD || isBilling(w.role),
        busy: m.isPending || draftMutation.isPending,
        company: currentCompany,
        missingCompanyFields: companyMissingFields(currentCompany),
        saveCompany: (info) => companyMutation.mutateAsync(info),
        savingCompany: companyMutation.isPending,
        act: (a, id, p = {}) => m.mutateAsync({ a, id, p }).then((r) => ("id" in r ? (r.id ?? null) : null)),
      }}
    >
      {children}
    </Ctx.Provider>
  );
}
export function useQuotes() {
  const value = useContext(Ctx);
  if (!value) throw Error("Devis indisponibles");
  return value;
}
