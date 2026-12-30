import { DEMO_BUILD } from "@/lib/demo";
import { isAdmin } from "@/lib/roles";
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { reviewQuote } from "@/lib/quote-review.functions";
import {
  Sparkles,
  FileText,
  Plus,
  Send,
  Receipt,
  Check,
  X,
  Download,
  ShieldCheck,
  Trash2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { WorkshopShell } from "./workshop-shell";
import { useWorkshop } from "./workshop-provider";
import { useQuotes } from "./quotes-provider";
import { useRegistry } from "./registry-provider";
import { useParts } from "./parts-provider";
import { partSalePrice } from "@/lib/parts";
import {
  freeLineKinds,
  hasInsurance,
  documentModel,
  documentModelLabels,
  documentModels,
  insuranceSplit,
  readInsurance,
  invoiceArchivePath,
  lineTotal,
  lineVatRate,
  quoteArchiveFolder,
  quoteContact,
  quoteExpired,
  quoteLabel,
  quoteStatuses,
  quoteValidUntil,
  quoteSendLabel,
  rateLabel,
  totals,
  type Invoice,
  type InvoiceDraft,
  type Quote,
  type QuoteLine,
} from "@/lib/quotes";
import {
  applicableRates,
  audienceForCustomerKind,
  audienceLabels,
  isoDay,
  rateAudiences,
  repriceLines,
  type RateAudience,
} from "@/lib/rates";
import { createDocument, documentBlob, downloadDocument } from "@/lib/quote-pdf";
import { PdfPreviewButton } from "./pdf-preview";
import { AcceptQuoteForm } from "./dossier/accept-quote";
import { ReasonDialog } from "./pilotage/reason-dialog";
import { FinalizePanel, quoteBlob } from "./quote-finalize";
import { SignatureFilters, SignaturePanel } from "./signature-panel";
import { signatureLabel } from "@/lib/signature";
import { isReceived, quoteAccepted } from "@/lib/workshop";
import { QuoteAssistants } from "./quote-assistants";
import { partsMargin } from "@/lib/quote-builders";

const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const day = (s: string) => new Date(s).toLocaleDateString("fr-FR");
export type QuotesSearch = {
  tab?: string | undefined;
  status?: string | undefined;
  q?: string | undefined;
  id?: string | undefined;
  page?: number | undefined;
  /** Filtre sur la signature en ligne (« en_attente », « signes »…). */
  sign?: string | undefined;
  /** Dossier pour lequel ouvrir directement un nouveau devis (bouton « Générer un devis »). */
  new?: string | undefined;
  /** Dossier pour lequel ouvrir directement une nouvelle facture brouillon, sans devis. */
  invoice?: string | undefined;
  /** Facture brouillon ouverte. */
  draft?: string | undefined;
  /** Assistant ouvert d’emblée dans le nouveau devis (« expertise » depuis le dossier). */
  assistant?: string | undefined;
};
const PAGE_SIZE = 25;
type InvoiceRow = Invoice & { quote_number?: string | undefined };
type DraftRow = InvoiceDraft & { quote_number?: string | undefined };
/** États de signature correspondant à chaque compteur, identiques à signature_counts(). */
const signatureStates: Record<string, string[]> = {
  a_envoyer: ["", "annule"],
  en_attente: ["preparation", "envoye", "consulte", "signe"],
  signes: ["accepte"],
  refuses: ["refuse"],
  expires: ["expire"],
  erreurs: ["erreur", "a_verifier"],
};
const matches = (text: string, term: string) => text.toLowerCase().includes(term.toLowerCase());

/** Liste paginée : filtrée et découpée par Lovable Cloud en réel, en mémoire pour la démonstration. */
function useQuoteList(search: QuotesSearch, tab: "devis" | "factures") {
  const w = useWorkshop(),
    s = useQuotes();
  const page = Math.max(1, Math.floor(search.page ?? 1));
  const term = (search.q ?? "").trim();
  const status = search.status ?? "";
  const sign = DEMO_BUILD ? "" : (search.sign ?? "");
  const from = (page - 1) * PAGE_SIZE;
  const enabled = !DEMO_BUILD && !!w.user && s.allowed;
  const list = useQuery({
    queryKey: ["quotes", "list", w.user?.id, tab, term, status, sign, page],
    enabled,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const safe = term.replace(/["\\%]/g, " ").trim();
      const or = ["number", "customer_name", "vehicle"].map((c) => `${c}.ilike."%${safe}%"`).join(",");
      if (tab === "devis") {
        let query = supabase.from("quotes").select("*, signature_state", { count: "exact" });
        if (status) query = query.eq("status", status);
        const states = signatureStates[sign];
        if (states) query = query.in("signature_state", states);
        if (sign === "a_envoyer") query = query.eq("status", "Finalisé").gte("quote_valid_until", new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }));
        if (safe) query = query.or(or);
        const r = await query
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, from + PAGE_SIZE - 1)
          .abortSignal(signal);
        if (r.error && r.error.code !== "PGRST103") throw r.error;
        return { quotes: (r.data ?? []) as unknown as Quote[], invoices: [] as InvoiceRow[], total: r.count ?? 0 };
      }
      let query = supabase.from("invoices").select("*, quotes(number)", { count: "exact" });
      if (safe) query = query.or(or);
      const r = await query
        .order("issued_at", { ascending: false })
        .order("id")
        .range(from, from + PAGE_SIZE - 1)
        .abortSignal(signal);
      if (r.error && r.error.code !== "PGRST103") throw r.error;
      return {
        quotes: [] as Quote[],
        invoices: (r.data ?? []).map((row) => ({
          ...(row as unknown as Invoice),
          quote_number: row.quotes?.number,
        })),
        total: r.count ?? 0,
      };
    },
  });
  const counts = useQuery({
    queryKey: ["quotes", "counts", w.user?.id],
    enabled,
    queryFn: async ({ signal }) => {
      const [a, b] = await Promise.all([
        supabase.from("quotes").select("id", { count: "exact", head: true }).abortSignal(signal),
        supabase.from("invoices").select("id", { count: "exact", head: true }).abortSignal(signal),
      ]);
      if (a.error) throw a.error;
      if (b.error) throw b.error;
      return { quotes: a.count ?? 0, invoices: b.count ?? 0 };
    },
  });
  if (DEMO_BUILD) {
    const quotes = s.demoQuotes.filter(
      (q) => (!status || q.status === status) && matches(`${q.number} ${q.customer_name} ${q.vehicle}`, term),
    );
    const invoices: InvoiceRow[] = s.demoInvoices
      .filter((i) => matches(`${i.number} ${i.customer_name} ${i.vehicle}`, term))
      .map((i) => ({ ...i, quote_number: s.demoQuotes.find((q) => q.id === i.quote_id)?.number }));
    return {
      page,
      quotes: quotes.slice(from, from + PAGE_SIZE),
      invoices: invoices.slice(from, from + PAGE_SIZE),
      total: tab === "devis" ? quotes.length : invoices.length,
      counts: { quotes: s.demoQuotes.length, invoices: s.demoInvoices.length } as { quotes: number; invoices: number } | undefined,
      loading: false,
      error: false,
    };
  }
  return {
    page,
    quotes: list.data?.quotes ?? [],
    invoices: list.data?.invoices ?? [],
    total: list.data?.total ?? 0,
    counts: counts.data,
    loading: list.isLoading || s.loading,
    error: list.isError || s.error,
  };
}
/** Devis ouvert depuis l’adresse de la page : relu seul, même s’il n’est pas sur la page affichée. */
export function useQuote(id: string | undefined) {
  const w = useWorkshop(),
    s = useQuotes();
  const q = useQuery({
    queryKey: ["quotes", "one", w.user?.id, id],
    enabled: !DEMO_BUILD && !!w.user && s.allowed && !!id,
    queryFn: async ({ signal }) => {
      const r = await supabase.from("quotes").select("*").eq("id", id!).abortSignal(signal).maybeSingle();
      if (r.error) throw r.error;
      return r.data as unknown as Quote | null;
    },
  });
  return DEMO_BUILD ? (s.demoQuotes.find((x) => x.id === id) ?? null) : (q.data ?? null);
}
/** Factures brouillon : peu nombreuses par nature, relues en une fois (les 200 plus récentes). */
export function useDrafts(): { rows: DraftRow[]; loading: boolean } {
  const w = useWorkshop(),
    s = useQuotes();
  const q = useQuery({
    queryKey: ["quotes", "drafts", w.user?.id],
    enabled: !DEMO_BUILD && !!w.user && s.allowed,
    queryFn: async ({ signal }) => {
      const r = await supabase
        .from("invoice_drafts")
        .select("*, quotes(number)")
        .order("updated_at", { ascending: false })
        .order("id")
        .limit(200)
        .abortSignal(signal);
      if (r.error) throw r.error;
      return r.data.map((row) => ({ ...(row as unknown as InvoiceDraft), quote_number: row.quotes?.number }));
    },
  });
  if (DEMO_BUILD)
    return {
      rows: s.demoDrafts.map((d) => ({ ...d, quote_number: s.demoQuotes.find((x) => x.id === d.quote_id)?.number })),
      loading: false,
    };
  return { rows: q.data ?? [], loading: q.isLoading };
}
export function useInvoiceOf(quoteId: string) {
  const w = useWorkshop(),
    s = useQuotes();
  const q = useQuery({
    queryKey: ["quotes", "invoice", w.user?.id, quoteId],
    enabled: !DEMO_BUILD && !!w.user && s.allowed,
    queryFn: async ({ signal }) => {
      const r = await supabase.from("invoices").select("*").eq("quote_id", quoteId).abortSignal(signal).maybeSingle();
      if (r.error) throw r.error;
      return r.data as unknown as Invoice | null;
    },
  });
  return DEMO_BUILD ? (s.demoInvoices.find((i) => i.quote_id === quoteId) ?? null) : (q.data ?? null);
}

export function QuotesPage({
  search,
  change,
}: {
  search: QuotesSearch;
  change: (p: QuotesSearch) => void;
}) {
  const w = useWorkshop(),
    s = useQuotes();
  // Le formulaire fige dossier, client et tarifs à son ouverture : attendre leur premier chargement (lien direct, page rechargée).
  const registry = useRegistry();
  const [formReady, setFormReady] = useState(false);
  if (!formReady && s.canWrite && !w.loading && !registry.loading && !s.loading) setFormReady(true);
  const [form, setForm] = useState<Quote | "new" | null>(null);
  const [invoiceForm, setInvoiceForm] = useState<DraftRow | "new" | null>(null);
  const drafts = useDrafts();
  const openDraft = drafts.rows.find((d) => d.id === search.draft);
  const tab = search.tab === "factures" ? "factures" : "devis";
  const list = useQuoteList(search, tab);
  const { quotes, invoices, total, page } = list;
  const open = useQuote(search.id);
  return (
    <WorkshopShell>
      {!s.allowed ? (
        <div className="empty-state">
          <ShieldCheck size={30} />
          <h1>Devis réservés à l’accueil et au responsable</h1>
        </div>
      ) : (
        <>
          <div className="page-heading">
            <div>
              <div className="eyebrow">DEVIS ET FACTURATION</div>
              <h1>{tab === "factures" ? "Factures" : "Devis"}</h1>
              <p>Chiffrez, faites accepter, envoyez au client puis transformez en facture.</p>
            </div>
            {s.canWrite ? (
              <button
                className="button primary"
                onClick={() => (tab === "factures" ? setInvoiceForm("new") : setForm("new"))}
                disabled={!w.data.cases.length}
              >
                <Plus size={16} /> {tab === "factures" ? "Nouvelle facture" : "Nouveau devis"}
              </button>
            ) : (
              <span className="badge">Consultation seule · documents réservés au service administratif et à l’administrateur</span>
            )}
          </div>
          {DEMO_BUILD && (
            <p className="registry-demo">
              Démonstration · devis fictifs, aucun e-mail réel envoyé.
            </p>
          )}
          <div className="vehicle-tabs quote-tabs">
            {(["devis", "factures"] as const).map((t) => (
              <button
                key={t}
                className={tab === t ? "selected" : ""}
                onClick={() => change({ tab: t, id: undefined, page: undefined })}
              >
                {t === "devis" ? "Devis" : "Factures"}
                {list.counts ? ` (${t === "devis" ? list.counts.quotes : list.counts.invoices})` : ""}
              </button>
            ))}
          </div>
          {tab === "devis" && <SignatureFilters value={search.sign} change={(sign) => change({ sign, status: undefined, page: undefined })} />}
          {tab === "factures" && drafts.rows.length > 0 && (
            <div className="vehicles-panel draft-panel">
              <div className="table-toolbar">
                <b>Factures brouillon ({drafts.rows.length})</b>
                <span className="table-subtext">Sans numéro, modifiables jusqu’à leur émission</span>
              </div>
              <div className="table-scroll">
                <table className="vehicle-table">
                  <thead>
                    <tr>
                      <th>Client</th>
                      <th>Véhicule</th>
                      <th>Modifiée le</th>
                      <th>Total TTC</th>
                      <th>Origine</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {drafts.rows.map((d) => (
                      <tr key={d.id}>
                        <td>{d.customer_name}</td>
                        <td>{d.vehicle}</td>
                        <td>{day(d.updated_at)}</td>
                        <td>{eur(totals(d.lines, d.vat_rate).ttc)}</td>
                        <td>{d.quote_number ? `Devis ${d.quote_number}` : "Sans devis"}</td>
                        <td>
                          <button
                            className="button secondary small"
                            aria-label={`Ouvrir la facture brouillon de ${d.customer_name}`}
                            onClick={() => change({ draft: d.id })}
                          >
                            <Receipt size={14} /> Ouvrir
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <div className="vehicles-panel">
            <div className="table-toolbar quote-toolbar">
              <input
                className="quote-search"
                aria-label="Rechercher un devis"
                placeholder="Numéro, client ou véhicule…"
                value={search.q ?? ""}
                onChange={(e) => change({ q: e.target.value || undefined, page: undefined })}
              />
              {tab === "devis" && (
                <select
                  className="registry-filter"
                  aria-label="Statut du devis"
                  value={search.status ?? ""}
                  onChange={(e) => change({ status: e.target.value || undefined, page: undefined })}
                >
                  <option value="">Tous les statuts</option>
                  {quoteStatuses.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              )}
            </div>
            {list.error ? (
              <div className="empty-state">Les devis n’ont pas pu être chargés.</div>
            ) : list.loading ? (
              <div className="empty-state">Chargement…</div>
            ) : (
              <div className="table-scroll">
                <table className="vehicle-table">
                  <thead>
                    <tr>
                      <th>Numéro</th>
                      <th>Client</th>
                      <th>Véhicule</th>
                      <th>Date</th>
                      <th>Total TTC</th>
                      <th>{tab === "devis" ? "Statut" : "Devis"}</th>
                      {tab === "devis" && <th>Facturation</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {tab === "devis"
                      ? quotes.map((q) => (
                          <tr key={q.id} className="quote-row" onClick={() => change({ id: q.id })}>
                            <td>
                              <button className="vehicle-link">{q.number}</button>
                            </td>
                            <td>{q.customer_name}</td>
                            <td>{q.vehicle}</td>
                            <td>{day(q.created_at)}</td>
                            <td>{eur(totals(q.lines, q.vat_rate).ttc)}</td>
                            <td>
                              <span className={`quote-status s-${quoteLabel(q)}`}>{quoteLabel(q)}</span>
                              {q.kind === "complementaire" && <span className="table-subtext"> · complémentaire</span>}
                              {q.signature_state ? <span className="table-subtext"> · {signatureLabel(q.signature_state)}</span> : quoteSendLabel(q) && <span className="table-subtext"> · {quoteSendLabel(q)}</span>}
                            </td>
                            <td>
                              <button
                                className={`button ${q.status === "Accepté" ? "primary" : "secondary"} small`}
                                aria-label={`${q.status === "Facturé" ? "Voir la facture du devis" : "Convertir en facture le devis"} ${q.number}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  change({ id: q.id });
                                }}
                              >
                                <Receipt size={14} /> {q.status === "Facturé" ? "Voir la facture" : s.canWrite ? "Convertir en facture" : "Voir le devis"}
                              </button>
                            </td>
                          </tr>
                        ))
                      : invoices.map((i) => (
                          <tr key={i.id}>
                            <td>
                              <button
                                className="vehicle-link"
                                aria-label={`Télécharger la facture ${i.number}`}
                                onClick={() =>
                                  downloadDocument(
                                    {
                                      type: "Facture",
                                      date: i.issued_at,
                                      ...i,
                                      quoteNumber: i.quote_number,
                                    },
                                    i.issuer ?? s.company,
                                  )
                                }
                              >
                                <Download size={13} /> {i.number}
                              </button>
                            </td>
                            <td>{i.customer_name}</td>
                            <td>{i.vehicle}</td>
                            <td>{day(i.issued_at)}</td>
                            <td>{eur(totals(i.lines, i.vat_rate).ttc)}</td>
                            <td>{i.quote_number ?? "Sans devis"}</td>
                          </tr>
                        ))}
                  </tbody>
                </table>
                {(tab === "devis" ? quotes : invoices).length === 0 && (
                  <div className="empty-small">
                    {tab === "devis" ? "Aucun devis" : "Aucune facture"}
                  </div>
                )}
                <div className="table-footer">
                  <span>
                    {total > 0
                      ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} sur ${total}`
                      : "0 résultat"}
                  </span>
                  <div>
                    <button
                      className="pagination-button"
                      aria-label="Page précédente"
                      disabled={page === 1}
                      onClick={() => change({ page: page - 1 > 1 ? page - 1 : undefined })}
                    >
                      <ChevronLeft size={15} />
                    </button>
                    <span className="current-page">{page}</span>
                    <button
                      className="pagination-button"
                      aria-label="Page suivante"
                      disabled={page * PAGE_SIZE >= total}
                      onClick={() => change({ page: page + 1 })}
                    >
                      <ChevronRight size={15} />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
          {open && (
            <QuoteDetail
              q={open}
              close={() => change({ id: undefined })}
              edit={() => setForm(open)}
              opened={(id) => change({ id })}
              toDraft={(id) => change({ id: undefined, tab: "factures", draft: id, page: undefined })}
            />
          )}
          {openDraft && (
            <DraftDetail
              d={openDraft}
              close={() => change({ draft: undefined })}
              edit={() => setInvoiceForm(openDraft)}
            />
          )}
          {s.canWrite && formReady && (invoiceForm || search.invoice) && (
            <QuoteForm
              kind="invoice"
              row={invoiceForm && invoiceForm !== "new" ? invoiceForm : null}
              initialCase={search.invoice}
              close={() => {
                setInvoiceForm(null);
                if (search.invoice) change({ invoice: undefined });
              }}
              onSaved={(id) => {
                setInvoiceForm(null);
                change({ tab: "factures", invoice: undefined, draft: id });
              }}
            />
          )}
          {s.canWrite && formReady && (form || search.new) && (
            <QuoteForm
              row={form && form !== "new" ? form : null}
              initialCase={search.new}
              assistant={search.assistant}
              close={() => {
                setForm(null);
                if (search.new) change({ new: undefined, assistant: undefined });
              }}
            />
          )}
        </>
      )}
    </WorkshopShell>
  );
}

/**
 * Originaux PDF archivés (accueil et responsable) : devis tels qu’envoyés et facture émise.
 * La facture étant figée, son original est déposé à la première ouverture s’il manque encore.
 */
function useArchives(q: Quote, invoice: Invoice | null, issuer: Parameters<typeof createDocument>[1], canWrite: boolean) {
  const w = useWorkshop();
  return useQuery({
    queryKey: ["quotes", "archives", w.user?.id, q.id, invoice?.id ?? "", q.send_attempt_id ?? ""],
    enabled: !DEMO_BUILD && !!w.user,
    queryFn: async () => {
      const store = supabase.storage.from("archives");
      const files: { label: string; path: string }[] = [];
      const sent = await store.list(quoteArchiveFolder(q.number), { sortBy: { column: "created_at", order: "asc" } });
      if (sent.error) throw sent.error;
      for (const f of sent.data)
        files.push({
          label: `Devis ${f.name.startsWith("final-") ? "finalisé" : "envoyé"} le ${f.created_at ? new Date(f.created_at).toLocaleString("fr-FR") : "—"}`,
          path: `${quoteArchiveFolder(q.number)}/${f.name}`,
        });
      if (invoice) {
        const path = invoiceArchivePath(invoice.number);
        const found = await store.list("factures", { search: `${invoice.number}.pdf` });
        if (found.error) throw found.error;
        const exists = found.data.some((f) => f.name === `${invoice.number}.pdf`);
        if (!exists && !canWrite) return files;
        if (!exists) {
          const pdf = await createDocument(
            { type: "Facture", date: invoice.issued_at, quoteNumber: q.number, quoteDate: q.created_at, ...invoice },
            invoice.issuer ?? issuer,
          );
          const saved = await store.upload(path, pdf.output("blob"), { contentType: "application/pdf" });
          if (saved.error && !/exist/i.test(saved.error.message)) throw saved.error;
        }
        files.push({ label: `Facture ${invoice.number}`, path });
      }
      return files;
    },
  });
}

export function QuoteDetail({ q, close, edit, toDraft, opened }: { q: Quote; close: () => void; edit: () => void; toDraft: (id: string) => void; opened: (id: string) => void }) {
  const s = useQuotes();
  const w = useWorkshop();
  const [asking, setAsking] = useState<"refuse" | "cancel" | "revise" | null>(null);
  const vehicle = w.data.cases.find((c) => c.id === q.case_id);
  const received = !!vehicle && isReceived(vehicle) && quoteAccepted(vehicle);
  const closed = !!vehicle && (!!vehicle.returned_at || !!vehicle.closed_at);
  const expired = quoteExpired(q);
  const draft = q.status === "Brouillon";
  // Seul un devis finalisé se présente au client.
  const waiting = q.status === "Finalisé" || q.status === "Envoyé";
  // Le véhicule est entré sur ce devis : il ne change plus, un devis complémentaire le complète.
  const locked = received && q.kind !== "complementaire" && q.status === "Accepté";
  const revisable = !closed && !locked && !(received && q.kind !== "complementaire") && !["Facturé", "Remplacé"].includes(q.status);
  const t = totals(q.lines, q.vat_rate);
  const invoice = useInvoiceOf(q.id);
  const archives = useArchives(q, invoice, s.company, s.canWrite);
  const split = insuranceSplit(t.ttc, q.insurance);
  const review = useServerFn(reviewQuote);
  const ai = useMutation({ mutationFn: () => review({ data: { quoteId: q.id } }) });
  const file = () => quoteBlob(q, s.company, draft || s.missingCompanyFields.length > 0);
  const pdf = async () => {
    try {
      const { blob, name } = await file();
      const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    } catch {
      toast.error("Le PDF est momentanément inaccessible");
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="quote-dialog">
        <DialogTitle>Devis {q.number}</DialogTitle>
        <DialogDescription>
          {q.customer_name} · {q.vehicle} ·{" "}
          <span className={`quote-status s-${q.status}`}>{q.status}</span>
        </DialogDescription>
        <table className="quote-lines">
          <tbody>
            {q.lines.map((l, i) => (
              <tr key={i}>
                <td>{l.label}</td>
                <td>{String(l.qty).replace(".", ",")}</td>
                <td>{eur(l.unit_price)}</td>
                <td>TVA {rateLabel(lineVatRate(l, q.vat_rate))}</td>
                <td>{eur(lineTotal(l))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="quote-totals">
          <span>Total HT {eur(t.ht)}</span>
          {t.rates.map((r) => (
            <span key={r.rate}>
              TVA {rateLabel(r.rate)}
              {t.rates.length > 1 ? ` sur ${eur(r.ht)}` : ""} {eur(r.vat)}
            </span>
          ))}
          <b>Total TTC {eur(t.ttc)}</b>
        </div>
        {hasInsurance(split.insurance) && (
          <div className="insurance-summary">
            <span>
              Assurance : <b>{split.insurance.name || "non précisée"}</b>
              {split.insurance.claim_number ? ` · sinistre n° ${split.insurance.claim_number}` : ""}
              {split.insurance.deductible > 0 ? ` · franchise ${eur(split.insurance.deductible)}` : ""}
            </span>
            <span>Prise en charge assurance {eur(split.covered)}</span>
            <b>Reste à payer par le client {eur(split.customer)}</b>
          </div>
        )}
        {!s.canWrite && (
          <p className="form-hint">Consultation seule : la modification, l’envoi, l’accord et la facturation sont réservés au service administratif et à l’administrateur.</p>
        )}
        {q.accepted_at && (
          <div className="alert-box ok">
            <Check size={18} />
            <div>
              <b>Accepté par {q.accepted_name || "le client"}{q.accepted_amount != null ? ` pour ${eur(q.accepted_amount)} TTC` : ""}</b>
              <p>
                {new Date(q.accepted_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · {q.accepted_method} · version {q.version ?? 1} · enregistré par{" "}
                {w.data.people.find((p) => p.id === q.accepted_by)?.display_name ?? "un collaborateur"}
                {!q.accepted_proof_path && !DEMO_BUILD ? " · aucun justificatif joint" : ""}
              </p>
              {q.accepted_proof_path && !DEMO_BUILD && (
                <button
                  className="text-button"
                  onClick={async () => {
                    const { data, error } = await supabase.storage
                      .from("dossiers")
                      .createSignedUrl(q.accepted_proof_path, 60);
                    if (error || !data?.signedUrl) toast.error("Le justificatif est inaccessible");
                    else window.open(data.signedUrl, "_blank", "noopener,noreferrer");
                  }}
                >
                  Voir la pièce justificative
                </button>
              )}
            </div>
          </div>
        )}
        {(quoteSendLabel(q) || q.send_error) && (
          <p className={q.send_status === "Échec" ? "warning-text" : "form-hint"}>
            E-mail : {quoteSendLabel(q)}
            {q.sent_at ? ` · ${day(q.sent_at)}` : ""}
            {q.send_error ? ` · ${q.send_error}` : ""}
          </p>
        )}
        {s.missingCompanyFields.length > 0 && (
          <div className="alert-box">
            <ShieldCheck size={18} />
            <div>
              <b>Envoi et nouvelle facture indisponibles</b>
              <p>À compléter : {s.missingCompanyFields.join(", ")}. Le PDF marqué « Brouillon » reste téléchargeable.</p>
              <Link className="text-button" to="/parametres">Compléter les informations de l’entreprise</Link>
            </div>
          </div>
        )}
        {s.canWrite && q.status === "Accepté" && (
          <div className="quote-review">
            <div className="quote-review-head">
              <b>Conversion du devis en facture</b>
              <button
                className="button secondary small"
                disabled={ai.isPending || DEMO_BUILD}
                title={DEMO_BUILD ? "Résumé IA disponible uniquement sur les dossiers réels" : undefined}
                onClick={() => ai.mutate()}
              >
                <Sparkles size={14} />{" "}
                {ai.isPending ? "Analyse en cours…" : ai.data ? "Relancer le résumé" : "Résumé IA"}
              </button>
            </div>
            {ai.data?.error && <p className="form-hint">{ai.data.error}</p>}
            {ai.isError && <p className="form-hint">Le résumé n’a pas pu être généré.</p>}
            {ai.data?.text && <p className="quote-review-text">{ai.data.text}</p>}
            <p className="form-hint">
              Suggestion générée par IA, à contrôler : elle ne remplace pas votre vérification.
            </p>
            <p className="form-hint">
              La conversion crée une facture brouillon reprenant le client, les lignes, les montants et l’assurance du devis. Vous pouvez la modifier librement ; le devis d’origine est conservé et la facture ne reçoit son numéro définitif qu’à l’émission.
            </p>
            <div className="quote-actions">
              <button
                className="button primary"
                disabled={s.busy}
                onClick={async () => {
                  const id = await s.actDraft("from_quote", q.id);
                  toDraft(id);
                }}
              >
                <Receipt size={14} /> {s.busy ? "Conversion en cours…" : "Convertir en facture"}
              </button>
            </div>
          </div>
        )}
        {s.canWrite && q.status !== "Accepté" && q.status !== "Facturé" && (
          <div className="quote-review">
            <b>Conversion du devis en facture</b>
            <p className="form-hint">
              {["Refusé", "Annulé", "Remplacé"].includes(q.status)
                ? `Ce devis est ${q.status.toLowerCase()} et ne peut pas être converti en facture.`
                : draft ? "Finalisez d’abord le devis, puis obtenez l’accord du client." : "Enregistrez d’abord l’accord du client ci-dessous. Vous pourrez ensuite vérifier le devis et le convertir en facture."}
            </p>
            <div className="quote-actions">
              <button className="button primary" disabled>
                <Receipt size={14} /> Convertir en facture
              </button>
            </div>
          </div>
        )}
        {["Refusé", "Annulé", "Remplacé"].includes(q.status) && q.closed_reason && <p className="form-hint">{q.status} · {q.closed_reason}</p>}
        {expired && <p className="warning-text">Ce devis a dépassé ses 30 jours de validité ({quoteValidUntil(q).toLocaleDateString("fr-FR")}). Préparez une nouvelle version, ou enregistrez un accord donné avant cette date.</p>}
        {s.canWrite && draft && !closed && !expired && <FinalizePanel q={q} edit={edit} />}
        <SignaturePanel q={q} sendable={waiting && !!q.final_path && !closed && !expired} issuer={s.company} />
        {s.canWrite && waiting && !closed && (
          <div className="quote-review">
            <b>Accord du client</b>
            <p className="form-hint">Un devis envoyé ou consulté n’est pas un devis accepté : enregistrez ici l’accord écrit ou signé, avec son justificatif.</p>
            <AcceptQuoteForm caseId={q.case_id} customer={q.customer_name} submit={(p) => s.act("accept", q.id, p)} />
          </div>
        )}
        {s.canWrite && !closed && (
          <div className="quote-actions">
            {(waiting || draft) && <button className="button secondary small" disabled={s.busy} onClick={() => setAsking("refuse")}><X size={14} /> Refusé par le client</button>}
            {revisable && (!draft || expired) && <button className="button secondary small" disabled={s.busy} onClick={() => setAsking("revise")}><FileText size={14} /> Préparer une nouvelle version</button>}
            {(waiting || draft || (q.status === "Accepté" && !locked)) && <button className="button secondary small" disabled={s.busy} onClick={() => setAsking("cancel")}><X size={14} /> Annuler le devis</button>}
          </div>
        )}
        {s.canWrite && locked && !closed && <p className="form-hint">Le véhicule est réceptionné sur ce devis : il n’est plus modifiable. Pour des travaux en plus, créez un nouveau devis dans le dossier ; il sera complémentaire.</p>}
        {asking && (
          <ReasonDialog
            title={{ refuse: "Devis refusé par le client", cancel: "Annuler ce devis", revise: "Préparer une nouvelle version" }[asking]}
            description={asking === "refuse" ? "Le véhicule ne pourra pas être réceptionné sur ce devis." : asking === "cancel" ? (q.status === "Accepté" ? "L’accord du client ne permettra plus de réceptionner le véhicule. Un rendez-vous déjà confirmé sera signalé." : "Le devis reste dans l’historique du dossier.") : q.status === "Accepté" ? "La version acceptée est conservée mais ne vaut plus accord : le client devra accepter la nouvelle version avant la réception." : "La version actuelle est conservée dans l’historique. La nouvelle repart en brouillon, valable 30 jours."}
            label="Motif"
            confirm={{ refuse: "Enregistrer le refus", cancel: "Annuler le devis", revise: "Créer la nouvelle version" }[asking]}
            suggestions={{ refuse: ["Prix trop élevé", "Réparation reportée", "Sans réponse du client"], cancel: ["Demande du client", "Erreur de saisie"], revise: ["Travaux modifiés", "Prix modifiés", "Devis expiré"] }[asking]}
            busy={s.busy}
            onConfirm={(reason) => s.act(asking, q.id, { reason }).then((id) => { if (asking === "revise" && id) opened(id); return true; }, () => false)}
            close={() => setAsking(null)}
          />
        )}
        <div className="quote-actions">
          <button className="button secondary small" onClick={pdf}>
            <FileText size={14} /> Télécharger le PDF{draft ? " brouillon" : ""}
          </button>
          {s.canWrite && draft && (
            <button className="button secondary small" onClick={edit}>Modifier</button>
          )}
          {s.canWrite && !draft && !["Refusé", "Annulé", "Remplacé"].includes(q.status) && !expired && (
            <button
              className="button secondary small"
              disabled={s.busy || s.missingCompanyFields.length > 0 || q.send_status === "En cours" || q.send_status === "Résultat à vérifier"}
              title={s.missingCompanyFields.length ? "Complétez d’abord les informations de l’entreprise" : q.send_status === "Résultat à vérifier" ? "Vérifiez l’envoi précédent avant une relance" : undefined}
              onClick={async () => {
                if (!q.customer_email) {
                  toast.error("Ajoutez l’adresse e-mail du client dans le devis");
                  return;
                }
                if (window.confirm(`Envoyer le devis ${q.number} avec son PDF à ${q.customer_email} ?`))
                  await s.act("send", q.id);
              }}
            >
              <Send size={14} /> {q.sent_at ? "Renvoyer avec PDF" : "Envoyer avec PDF"}
            </button>
          )}
          <PdfPreviewButton label="Aperçu et impression du devis" build={file} />
          {invoice && (
            <PdfPreviewButton
              label="Aperçu de la facture"
              build={() =>
                documentBlob(
                  { type: "Facture", date: invoice.issued_at, quoteNumber: q.number, quoteDate: q.created_at, ...invoice },
                  invoice.issuer ?? s.company,
                )
              }
            />
          )}
          {invoice && (
            <button
              className="button primary small"
              onClick={() =>
                downloadDocument(
                  { type: "Facture", date: invoice.issued_at, quoteNumber: q.number, quoteDate: q.created_at, ...invoice },
                  invoice.issuer ?? s.company,
                )
              }
            >
              <Download size={14} /> Facture {invoice.number}
            </button>
          )}
        </div>
        {!DEMO_BUILD && (
          <div className="quote-review">
            <b>Originaux archivés</b>
            {archives.isLoading ? (
              <p className="form-hint">Recherche des originaux…</p>
            ) : archives.isError ? (
              <p className="warning-text">Les originaux archivés sont momentanément inaccessibles.</p>
            ) : archives.data?.length ? (
              <div className="quote-actions">
                {archives.data.map((f) => (
                  <button
                    key={f.path}
                    className="text-button"
                    onClick={async () => {
                      const { data, error } = await supabase.storage.from("archives").createSignedUrl(f.path, 60);
                      if (error || !data?.signedUrl) toast.error("L’original est inaccessible");
                      else window.open(data.signedUrl, "_blank", "noopener,noreferrer");
                    }}
                  >
                    <FileText size={13} /> {f.label}
                  </button>
                ))}
              </div>
            ) : (
              <p className="form-hint">
                Aucun original pour l’instant : le PDF est conservé à la finalisation du devis et à l’émission de la facture.
              </p>
            )}
          </div>
        )}
        <p className="form-hint">
          {DEMO_BUILD
            ? "Démonstration : l’envoi est marqué « Mode test » et aucun e-mail réel n’est envoyé."
            : "Le statut « Envoyé » apparaît uniquement après remise de l’e-mail au service d’envoi. Le téléchargement du PDF est une action distincte."}
        </p>
      </DialogContent>
    </Dialog>
  );
}

export function DraftDetail({ d, close, edit }: { d: DraftRow; close: () => void; edit: () => void }) {
  const s = useQuotes(),
    w = useWorkshop();
  const [checked, setChecked] = useState(false);
  const t = totals(d.lines, d.vat_rate);
  const split = insuranceSplit(t.ttc, d.insurance);
  const issue = async () => {
    const invoiceId = await s.actDraft("issue", d.id);
    if (!DEMO_BUILD) {
      // L’original de la facture est archivé dès l’émission ; un échec n’annule pas la facture.
      try {
        const r = await supabase.from("invoices").select("*").eq("id", invoiceId).single();
        if (r.error) throw r.error;
        const invoice = r.data as unknown as Invoice;
        const pdf = await createDocument(
          { type: "Facture", date: invoice.issued_at, quoteNumber: d.quote_number, ...invoice },
          invoice.issuer ?? s.company,
        );
        const saved = await supabase.storage
          .from("archives")
          .upload(invoiceArchivePath(invoice.number), pdf.output("blob"), { contentType: "application/pdf" });
        if (saved.error && !/exist/i.test(saved.error.message)) throw saved.error;
      } catch {
        toast.warning("Facture émise, mais son original PDF n’a pas pu être archivé. Téléchargez-le depuis la liste des factures.");
      }
    }
    close();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="quote-dialog">
        <DialogTitle>Facture brouillon</DialogTitle>
        <DialogDescription>
          {d.customer_name} · {d.vehicle} · {d.quote_number ? `issue du devis ${d.quote_number}` : "sans devis"}
        </DialogDescription>
        <table className="quote-lines">
          <tbody>
            {d.lines.map((l, i) => (
              <tr key={i}>
                <td>{l.label}</td>
                <td>{String(l.qty).replace(".", ",")}</td>
                <td>{eur(l.unit_price)}</td>
                <td>TVA {rateLabel(lineVatRate(l, d.vat_rate))}</td>
                <td>{eur(lineTotal(l))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="quote-totals">
          <span>Total HT {eur(t.ht)}</span>
          {t.rates.map((r) => (
            <span key={r.rate}>
              TVA {rateLabel(r.rate)}
              {t.rates.length > 1 ? ` sur ${eur(r.ht)}` : ""} {eur(r.vat)}
            </span>
          ))}
          <b>Total TTC {eur(t.ttc)}</b>
        </div>
        {hasInsurance(split.insurance) && (
          <div className="insurance-summary">
            <span>
              Assurance : <b>{split.insurance.name || "non précisée"}</b>
              {split.insurance.claim_number ? ` · sinistre n° ${split.insurance.claim_number}` : ""}
              {split.insurance.deductible > 0 ? ` · franchise ${eur(split.insurance.deductible)}` : ""}
            </span>
            <span>Prise en charge assurance {eur(split.covered)}</span>
            <b>Reste à payer par le client {eur(split.customer)}</b>
          </div>
        )}
        <div className="quote-actions">
          <PdfPreviewButton
            label="Aperçu et impression"
            build={() => documentBlob({ type: "Facture", number: "BROUILLON", date: d.updated_at, draft: true, quoteNumber: d.quote_number, ...d }, s.company)}
          />
          <button
            className="button secondary small"
            onClick={() =>
              downloadDocument(
                { type: "Facture", number: "BROUILLON", date: d.updated_at, draft: true, quoteNumber: d.quote_number, ...d },
                s.company,
              )
            }
          >
            <FileText size={14} /> Télécharger le PDF brouillon
          </button>
          {s.canWrite && (
            <button className="button secondary small" onClick={edit}>
              Modifier
            </button>
          )}
          {s.canWrite && (
            <button
              className="button secondary small"
              disabled={s.busy}
              onClick={async () => {
                if (!window.confirm("Supprimer cette facture brouillon ? Le devis d’origine est conservé.")) return;
                await s.actDraft("delete", d.id);
                close();
              }}
            >
              <Trash2 size={14} /> Supprimer le brouillon
            </button>
          )}
        </div>
        {s.canWrite ? (
          <div className="quote-review">
            <b>Émission de la facture</b>
            {s.missingCompanyFields.length > 0 && (
              <p className="warning-text">
                Émission indisponible : complétez {s.missingCompanyFields.join(", ")} dans Paramètres.
              </p>
            )}
            <label className="quote-review-check">
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> J’ai vérifié les
              montants, le client et les lignes de la facture
            </label>
            <p className="form-hint">
              L’émission attribue le numéro définitif. La facture ne pourra plus être modifiée ni supprimée
              {d.quote_number ? ` et le devis ${d.quote_number} passera à « Facturé »` : ""}.
            </p>
            <div className="quote-actions">
              <button
                className="button primary"
                disabled={s.busy || !checked || s.missingCompanyFields.length > 0}
                title={!checked ? "Confirmez d’abord la vérification" : s.missingCompanyFields.length ? "Complétez les informations de l’entreprise" : undefined}
                onClick={issue}
              >
                <Receipt size={14} /> {s.busy ? "Émission en cours…" : "Émettre la facture"}
              </button>
            </div>
          </div>
        ) : (
          <p className="form-hint">Consultation seule : la modification et l’émission sont réservées à l’administrateur.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function QuoteForm({
  row,
  close,
  initialCase,
  kind = "quote",
  onSaved,
  assistant,
}: {
  row: Quote | InvoiceDraft | null;
  close: () => void;
  initialCase?: string | undefined;
  /** « invoice » : le même formulaire enregistre une facture brouillon au lieu d’un devis. */
  kind?: "quote" | "invoice";
  onSaved?: (id: string) => void;
  assistant?: string | undefined;
}) {
  const w = useWorkshop(),
    s = useQuotes(),
    registry = useRegistry(),
    parts = useParts();
  const invoice = kind === "invoice";
  // Une facture peut concerner un véhicule déjà restitué ; un devis, non.
  const cases = w.data.cases.filter((c) => invoice || (!c.returned_at && !c.closed_at) || c.id === row?.case_id);
  const today = useMemo(() => isoDay(), []);
  const contact = (id: string) => quoteContact(w.data.cases.find((c) => c.id === id), registry.data);
  const [caseId, setCaseId] = useState(
    row?.case_id ?? cases.find((c) => c.id === initialCase)?.id ?? cases[0]?.id ?? "",
  );
  const first = contact(caseId);
  const [audience, setAudience] = useState<RateAudience>(() => audienceForCustomerKind(first.kind));
  const offered = applicableRates(s.rates, today, audience);
  const [name, setName] = useState(row?.customer_name ?? first.name);
  const [email, setEmail] = useState(row?.customer_email ?? first.email);
  const [address, setAddress] = useState(row?.customer_address ?? first.address);
  // Première ligne proposée : la main-d’œuvre si la grille en contient, sinon la première prestation.
  const starter = offered.find((r) => /main-d.œuvre/i.test(r.label)) ?? offered[0];
  // Chaque ligne porte son taux ; les anciennes lignes sans taux reprennent celui du devis.
  const [lines, setLines] = useState<QuoteLine[]>(
    () =>
      row?.lines.map((l) => ({ ...l, vat_rate: lineVatRate(l, row.vat_rate) })) ?? [
        starter
          ? { kind: starter.service_key, label: starter.label, qty: 1, unit_price: starter.price, vat_rate: starter.vat_rate }
          : { kind: "Autre", label: "", qty: 1, unit_price: 0, vat_rate: 20 },
      ],
  );
  const vat = lines[0]?.vat_rate ?? row?.vat_rate ?? 20;
  // Tant que la ligne proposée n’a pas été touchée, un assistant la remplace au lieu de s’y ajouter.
  const [pristine, setPristine] = useState(!row);
  const [ins, setIns] = useState(() => readInsurance(row?.insurance));
  const [template, setTemplate] = useState(row?.template ?? "");
  const set = (i: number, p: Partial<QuoteLine>) => {
    setPristine(false);
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  };
  const addLines = (added: QuoteLine[]) => {
    setLines((ls) => (pristine ? added : [...ls, ...added]));
    setPristine(false);
  };
  const switchAudience = (next: RateAudience) => {
    setLines((ls) => repriceLines(ls, offered, applicableRates(s.rates, today, next)));
    setAudience(next);
  };
  const t = totals(lines, vat);
  const split = insuranceSplit(t.ttc, ins);
  const margin = partsMargin(lines);
  const [mileage, setMileage] = useState(() => String((invoice && row ? (row as InvoiceDraft).mileage : cases.find((c) => c.id === caseId)?.mileage) || ""));
  const { role } = useWorkshop();
  const target = w.data.cases.find((c) => c.id === caseId);
  const extra = !invoice && (row ? "kind" in row && row.kind === "complementaire" : !!target && isReceived(target) && quoteAccepted(target));
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="quote-dialog">
        <DialogTitle>
          {invoice
            ? row
              ? "Modifier la facture brouillon"
              : "Nouvelle facture (brouillon)"
            : row && "number" in row
              ? `Modifier ${row.number}`
              : extra ? "Nouveau devis complémentaire" : "Nouveau devis"}
        </DialogTitle>
        <DialogDescription>
          Coordonnées reprises de la fiche client du véhicule et tarifs proposés depuis la grille en vigueur ;
          tout reste modifiable ligne par ligne.
        </DialogDescription>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const payload = {
              case_id: caseId,
              customer_name: name,
              customer_email: email,
              customer_address: address,
              vat_rate: vat,
              lines,
              insurance: ins,
              template,
              ...(invoice ? { mileage: mileage ? Number(mileage) : null } : {}),
            };
            if (invoice) {
              const id = await s.actDraft("save", row?.id ?? null, payload);
              if (onSaved) onSaved(id);
              else close();
              return;
            }
            await s.act("save", row?.id ?? null, payload);
            close();
          }}
        >
          <div className="form-grid">
            <label className="form-field">
              <span>Dossier véhicule *</span>
              <select
                value={caseId}
                disabled={!!row}
                onChange={(e) => {
                  setCaseId(e.target.value);
                  const n = contact(e.target.value);
                  setName(n.name);
                  setEmail(n.email);
                  setAddress(n.address);
                  setMileage(String(cases.find((c) => c.id === e.target.value)?.mileage || ""));
                  switchAudience(audienceForCustomerKind(n.kind));
                }}
              >
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.plate} · {c.brand} {c.model} · {c.client_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Client *</span>
              <input value={name} onChange={(e) => setName(e.target.value)} required />
            </label>
            <label className="form-field">
              <span>E-mail du client</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="form-field">
              <span>Adresse du client</span>
              <input value={address} onChange={(e) => setAddress(e.target.value)} />
            </label>
            {invoice && (
              <label className="form-field">
                <span>Kilométrage du véhicule</span>
                <input type="number" min="1" max="9999999" step="1" value={mileage} placeholder="Non renseigné" onChange={(e) => setMileage(e.target.value)} />
              </label>
            )}
            <label className="form-field">
              <span>Grille tarifaire appliquée</span>
              <select value={audience} onChange={(e) => switchAudience(e.target.value as RateAudience)}>
                {rateAudiences.filter((a) => a !== "Tous").map((a) => (
                  <option key={a} value={a}>
                    {audienceLabels[a]}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Modèle du document PDF</span>
              <select value={template} onChange={(e) => setTemplate(e.target.value)}>
                <option value="">Automatique · {documentModelLabels[documentModel(lines)]}</option>
                {documentModels.map((m) => (
                  <option key={m} value={m}>
                    {documentModelLabels[m]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <QuoteAssistants
            caseId={caseId}
            offered={offered}
            audience={audience === "Tous" ? "" : audience}
            today={today}
            onAdd={addLines}
            onInsurance={(p) => setIns((i) => ({ ...i, ...p }))}
            vat={vat}
            target={invoice ? "à la facture" : "au devis"}
            initialMode={row ? undefined : assistant}
          />
          <div className="form-section-title">Lignes</div>
          <div className="quote-line-edit quote-line-head" aria-hidden="true">
            <span>Prestation</span>
            <span>Désignation</span>
            <span>Quantité</span>
            <span>Prix unitaire HT</span>
            <span>TVA %</span>
            <span />
          </div>
          {lines.map((l, i) => (
            <div className="quote-line-edit" key={i}>
              <select
                aria-label="Type de ligne"
                value={l.kind}
                onChange={(e) => {
                  const k = offered.find((r) => r.service_key === e.target.value);
                  if (!k) return set(i, { kind: e.target.value, label: e.target.value, unit_price: 0, qty: e.target.value === "Remise" ? 1 : l.qty });
                  set(i, { kind: k.service_key, label: k.label, unit_price: k.price, vat_rate: k.vat_rate });
                }}
              >
                {offered.map((k) => (
                  <option key={k.service_key} value={k.service_key}>
                    {k.label} · {k.pricing === "Horaire" ? "heure" : k.pricing === "Unitaire" ? "unité" : "forfait"}
                  </option>
                ))}
                {freeLineKinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
                {!offered.some((k) => k.service_key === l.kind) &&
                  !freeLineKinds.some((k) => k === l.kind) && <option value={l.kind}>Tarif d’origine</option>}
              </select>
              <input
                aria-label="Désignation"
                value={l.label}
                onChange={(e) => set(i, { label: e.target.value })}
              />
              <input
                aria-label="Quantité"
                type="number"
                step="0.1"
                min="0.1"
                value={l.qty}
                onChange={(e) => set(i, { qty: Number(e.target.value) })}
              />
              <input
                aria-label={l.kind === "Remise" ? "Montant de la remise HT" : "Prix unitaire HT"}
                title={l.kind === "Remise" ? "Montant de la remise HT, déduit du total" : undefined}
                type="number"
                step="0.01"
                min="0"
                value={Math.abs(l.unit_price)}
                onChange={(e) => {
                  const v = Math.abs(Number(e.target.value));
                  set(i, { unit_price: l.kind === "Remise" && v > 0 ? -v : v });
                }}
              />
              <input
                aria-label="TVA % de la ligne"
                title="Taux de TVA de la ligne (%)"
                type="number"
                step="0.1"
                min="0"
                max="100"
                value={lineVatRate(l, vat)}
                onChange={(e) => set(i, { vat_rate: Number(e.target.value) })}
              />
              <button
                type="button"
                className="icon-button"
                aria-label="Supprimer la ligne"
                onClick={() => {
                  setPristine(false);
                  setLines((ls) => ls.filter((_, j) => j !== i));
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <div className="quote-actions">
            <button
              type="button"
              className="text-button"
              onClick={() => addLines([{ kind: "Pièce", label: "Pièce", qty: 1, unit_price: 0, vat_rate: 20 }])}
            >
              + Ajouter une ligne
            </button>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setPristine(false);
                setLines((ls) => [...ls, { kind: "Remise", label: "Remise", qty: 1, unit_price: 0, vat_rate: vat }]);
              }}
            >
              + Remise
            </button>
            {parts.parts.some((part) => part.active) && (
              <select
                aria-label="Ajouter une pièce du catalogue"
                value=""
                onChange={(e) => {
                  const part = parts.parts.find((item) => item.id === e.target.value);
                  if (!part) return;
                  const price = partSalePrice(part, parts.rules, audience === "Tous" ? "" : audience, today);
                  addLines([{ kind: "Pièce", label: `${part.sku} · ${part.name}`, qty: 1, unit_price: price, vat_rate: part.vat_rate, cost: part.purchase_price }]);
                  e.target.value = "";
                }}
              >
                <option value="">+ Pièce du catalogue au prix proposé</option>
                {parts.parts.filter((part) => part.active).map((part) => (
                  <option key={part.id} value={part.id}>{part.sku} · {part.name} · {eur(partSalePrice(part, parts.rules, audience === "Tous" ? "" : audience, today))}</option>
                ))}
              </select>
            )}
          </div>
          <div className="form-section-title">Assurance (facultatif)</div>
          <div className="form-grid">
            <label className="form-field">
              <span>Nom de l’assurance</span>
              <input value={ins.name} maxLength={120} onChange={(e) => setIns({ ...ins, name: e.target.value })} />
            </label>
            <label className="form-field">
              <span>Numéro de sinistre</span>
              <input value={ins.claim_number} maxLength={80} onChange={(e) => setIns({ ...ins, claim_number: e.target.value })} />
            </label>
            <label className="form-field">
              <span>Franchise TTC (€)</span>
              <input type="number" step="0.01" min="0" value={ins.deductible || ""} onChange={(e) => setIns({ ...ins, deductible: Math.max(0, Number(e.target.value)) })} />
            </label>
            <label className="form-field">
              <span>Prise en charge par l’assurance TTC (€)</span>
              <input type="number" step="0.01" min="0" value={ins.covered || ""} onChange={(e) => setIns({ ...ins, covered: Math.max(0, Number(e.target.value)) })} />
            </label>
          </div>
          <div className="quote-actions">
            <button
              type="button"
              className="text-button"
              onClick={() => setIns({ ...ins, covered: Math.max(0, Math.round((t.ttc - ins.deductible) * 100) / 100) })}
            >
              Calculer la prise en charge : total TTC − franchise
            </button>
          </div>
          {ins.covered > t.ttc && <p className="warning-text">La prise en charge dépasse le total du devis.</p>}
          {margin.known > 0 && (DEMO_BUILD || isAdmin(role)) && (
            <p className="form-hint">
              Information interne, jamais imprimée : marge sur les pièces dont le prix d’achat est connu {eur(margin.margin)} ({String(margin.rate).replace(".", ",")} %).
            </p>
          )}
          <div className="quote-totals">
            <span>HT {eur(t.ht)}</span>
            {t.rates.map((r) => (
              <span key={r.rate}>
                TVA {rateLabel(r.rate)} {eur(r.vat)}
              </span>
            ))}
            <b>TTC {eur(t.ttc)}</b>
            {ins.covered > 0 && (
              <>
                <span>Prise en charge assurance {eur(split.covered)}</span>
                <b>Reste à payer par le client {eur(split.customer)}</b>
              </>
            )}
          </div>
          {extra && <p className="form-hint">Le véhicule est déjà réceptionné : ce devis ne reprend que les travaux supplémentaires. Ils pourront commencer après l’accord du client.</p>}
          <button className="button primary full" disabled={s.busy}>
            {invoice ? "Enregistrer la facture brouillon" : "Enregistrer le devis"}
          </button>
          {invoice && (
            <p className="form-hint">Le brouillon n’a pas de numéro : la facture définitive est créée seulement quand vous l’émettez.</p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
