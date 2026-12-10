import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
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
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { WorkshopShell } from "./workshop-shell";
import { useWorkshop } from "./workshop-provider";
import { useQuotes } from "./quotes-provider";
import {
  acceptMethods,
  lineKinds,
  quoteStatuses,
  totals,
  type Quote,
  type QuoteLine,
} from "@/lib/quotes";
import { downloadDocument } from "@/lib/quote-pdf";

const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const day = (s: string) => new Date(s).toLocaleDateString("fr-FR");
export type QuotesSearch = {
  tab?: string | undefined;
  status?: string | undefined;
  q?: string | undefined;
  id?: string | undefined;
};

export function QuotesPage({
  search,
  change,
}: {
  search: QuotesSearch;
  change: (p: QuotesSearch) => void;
}) {
  const w = useWorkshop(),
    s = useQuotes();
  const [form, setForm] = useState<Quote | "new" | null>(null);
  const tab = search.tab === "factures" ? "factures" : "devis";
  const term = (search.q ?? "").toLowerCase();
  const quotes = s.quotes.filter(
    (q) =>
      (!search.status || q.status === search.status) &&
      `${q.number} ${q.customer_name} ${q.vehicle}`.toLowerCase().includes(term),
  );
  const invoices = s.invoices.filter((i) =>
    `${i.number} ${i.customer_name} ${i.vehicle}`.toLowerCase().includes(term),
  );
  const open = s.quotes.find((q) => q.id === search.id) ?? null;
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
              <h1>Devis</h1>
              <p>Chiffrez, faites accepter, envoyez au client puis transformez en facture.</p>
            </div>
            <button
              className="button primary"
              onClick={() => setForm("new")}
              disabled={!w.data.cases.length}
            >
              <Plus size={16} /> Nouveau devis
            </button>
          </div>
          {w.demo && (
            <p className="registry-demo">
              Démonstration · devis fictifs, aucun e-mail réel envoyé.
            </p>
          )}
          <div className="vehicle-tabs quote-tabs">
            {(["devis", "factures"] as const).map((t) => (
              <button
                key={t}
                className={tab === t ? "selected" : ""}
                onClick={() => change({ tab: t, id: undefined })}
              >
                {t === "devis" ? `Devis (${s.quotes.length})` : `Factures (${s.invoices.length})`}
              </button>
            ))}
          </div>
          <div className="vehicles-panel">
            <div className="table-toolbar quote-toolbar">
              <input
                className="quote-search"
                aria-label="Rechercher un devis"
                placeholder="Numéro, client ou véhicule…"
                value={search.q ?? ""}
                onChange={(e) => change({ q: e.target.value || undefined })}
              />
              {tab === "devis" && (
                <select
                  className="registry-filter"
                  aria-label="Statut du devis"
                  value={search.status ?? ""}
                  onChange={(e) => change({ status: e.target.value || undefined })}
                >
                  <option value="">Tous les statuts</option>
                  {quoteStatuses.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              )}
            </div>
            {s.error ? (
              <div className="empty-state">Les devis n’ont pas pu être chargés.</div>
            ) : s.loading ? (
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
                              <span className={`quote-status s-${q.status}`}>{q.status}</span>
                              {q.sent_at && <span className="table-subtext"> · envoyé</span>}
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
                                  downloadDocument({
                                    type: "Facture",
                                    date: i.issued_at,
                                    quoteNumber: s.quotes.find((q) => q.id === i.quote_id)?.number,
                                    ...i,
                                  })
                                }
                              >
                                <Download size={13} /> {i.number}
                              </button>
                            </td>
                            <td>{i.customer_name}</td>
                            <td>{i.vehicle}</td>
                            <td>{day(i.issued_at)}</td>
                            <td>{eur(totals(i.lines, i.vat_rate).ttc)}</td>
                            <td>{s.quotes.find((q) => q.id === i.quote_id)?.number}</td>
                          </tr>
                        ))}
                  </tbody>
                </table>
                {(tab === "devis" ? quotes : invoices).length === 0 && (
                  <div className="empty-small">
                    {tab === "devis" ? "Aucun devis" : "Aucune facture"}
                  </div>
                )}
              </div>
            )}
          </div>
          {open && (
            <QuoteDetail
              q={open}
              close={() => change({ id: undefined })}
              edit={() => setForm(open)}
            />
          )}
          {form && <QuoteForm row={form === "new" ? null : form} close={() => setForm(null)} />}
        </>
      )}
    </WorkshopShell>
  );
}

function QuoteDetail({ q, close, edit }: { q: Quote; close: () => void; edit: () => void }) {
  const s = useQuotes();
  const [method, setMethod] = useState<string>("Signature");
  const t = totals(q.lines, q.vat_rate);
  const invoice = s.invoices.find((i) => i.quote_id === q.id);
  const [checked, setChecked] = useState(false);
  const review = useServerFn(reviewQuote);
  const ai = useMutation({
    mutationFn: () =>
      review({
        data: {
          number: q.number,
          customer_name: q.customer_name,
          customer_email: q.customer_email,
          customer_address: q.customer_address,
          vehicle: q.vehicle,
          status: q.status,
          vat_rate: q.vat_rate,
          accepted_method: q.accepted_method,
          sent: !!q.sent_at,
          lines: q.lines,
        },
      }),
  });
  const pdf = () =>
    downloadDocument({
      type: "Devis",
      date: q.created_at,
      accepted: q.accepted_at,
      ...q,
    });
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
                <td>{eur(l.qty * l.unit_price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="quote-totals">
          <span>Total HT {eur(t.ht)}</span>
          <span>
            TVA {q.vat_rate} % {eur(t.vat)}
          </span>
          <b>Total TTC {eur(t.ttc)}</b>
        </div>
        {q.accepted_at && (
          <p className="form-hint">
            Accepté le {day(q.accepted_at)} ({q.accepted_method}) · démarrage des travaux notifié
            {q.sent_at && ` · envoyé au client le ${day(q.sent_at)} (mode test)`}
          </p>
        )}
        {q.status === "Accepté" && (
          <div className="quote-review">
            <div className="quote-review-head">
              <b>Avant facturation</b>
              <button
                className="button secondary small"
                disabled={ai.isPending}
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
            <label className="quote-review-check">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
              />{" "}
              J’ai vérifié les montants, le client et les lignes du devis
            </label>
          </div>
        )}
        <div className="quote-actions">
          <button className="button secondary small" onClick={pdf}>
            <FileText size={14} /> Télécharger le PDF
          </button>
          {q.status === "Brouillon" && (
            <>
              <button className="button secondary small" onClick={edit}>
                Modifier
              </button>
              <select
                aria-label="Mode d’acceptation"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
              >
                {acceptMethods.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              <button
                className="button primary small"
                disabled={s.busy}
                onClick={() => s.act("accept", q.id, { method })}
              >
                <Check size={14} /> Accepté par le client
              </button>
              <button
                className="button secondary small"
                disabled={s.busy}
                onClick={() => s.act("refuse", q.id)}
              >
                <X size={14} /> Refusé
              </button>
            </>
          )}
          {(q.status === "Accepté" || q.status === "Facturé") && (
            <button
              className="button secondary small"
              disabled={s.busy}
              onClick={async () => {
                await s.act("send", q.id);
                await pdf();
              }}
            >
              <Send size={14} /> {q.sent_at ? "Renvoyer au client" : "Envoyer au client"}
            </button>
          )}
          {q.status === "Accepté" && (
            <button
              className="button primary small"
              disabled={s.busy || !checked}
              title={checked ? undefined : "Confirmez d’abord la vérification"}
              onClick={() => s.act("invoice", q.id)}
            >
              <Receipt size={14} /> Transformer en facture
            </button>
          )}
          {invoice && (
            <button
              className="button primary small"
              onClick={() =>
                downloadDocument({
                  type: "Facture",
                  date: invoice.issued_at,
                  quoteNumber: q.number,
                  ...invoice,
                })
              }
            >
              <Download size={14} /> Facture {invoice.number}
            </button>
          )}
        </div>
        {(q.status === "Accepté" || q.status === "Facturé") && (
          <p className="form-hint">
            Mode test : l’envoi est enregistré et le PDF avec mentions légales est téléchargé, aucun
            e-mail réel n’est envoyé{q.customer_email ? ` à ${q.customer_email}` : ""}.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function QuoteForm({ row, close }: { row: Quote | null; close: () => void }) {
  const w = useWorkshop(),
    s = useQuotes();
  const cases = w.data.cases.filter((c) => !c.returned_at);
  const [caseId, setCaseId] = useState(row?.case_id ?? cases[0]?.id ?? "");
  const c = w.data.cases.find((c) => c.id === caseId);
  const [name, setName] = useState(row?.customer_name ?? c?.client_name ?? "");
  const [email, setEmail] = useState(row?.customer_email ?? "");
  const [address, setAddress] = useState(row?.customer_address ?? "");
  const [vat, setVat] = useState(row?.vat_rate ?? 20);
  const [lines, setLines] = useState<QuoteLine[]>(
    row?.lines ?? [{ kind: "T1", label: "Main-d’œuvre T1", qty: 1, unit_price: 95 }],
  );
  const set = (i: number, p: Partial<QuoteLine>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const t = totals(lines, vat);
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="quote-dialog">
        <DialogTitle>{row ? `Modifier ${row.number}` : "Nouveau devis"}</DialogTitle>
        <DialogDescription>
          Tarifs horaires HT de l’atelier préremplis, modifiables ligne par ligne.
        </DialogDescription>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await s.act("save", row?.id ?? null, {
              case_id: caseId,
              customer_name: name,
              customer_email: email,
              customer_address: address,
              vat_rate: vat,
              lines,
            });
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
                  const n = w.data.cases.find((x) => x.id === e.target.value);
                  if (n) setName(n.client_name);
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
          </div>
          <div className="form-section-title">Lignes</div>
          {lines.map((l, i) => (
            <div className="quote-line-edit" key={i}>
              <select
                aria-label="Type de ligne"
                value={l.kind}
                onChange={(e) => {
                  const k = lineKinds.find((k) => k.kind === e.target.value)!;
                  set(i, { kind: k.kind, label: k.label, unit_price: k.price });
                }}
              >
                {lineKinds.map((k) => (
                  <option key={k.kind} value={k.kind}>
                    {k.kind}
                  </option>
                ))}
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
                aria-label="Prix unitaire HT"
                type="number"
                step="0.01"
                min="0"
                value={l.unit_price}
                onChange={(e) => set(i, { unit_price: Number(e.target.value) })}
              />
              <button
                type="button"
                className="icon-button"
                aria-label="Supprimer la ligne"
                onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="text-button"
            onClick={() =>
              setLines((ls) => [...ls, { kind: "Pièce", label: "Pièce", qty: 1, unit_price: 0 }])
            }
          >
            + Ajouter une ligne
          </button>
          <div className="quote-totals">
            <label>
              TVA %{" "}
              <input
                type="number"
                step="0.1"
                min="0"
                value={vat}
                onChange={(e) => setVat(Number(e.target.value))}
              />
            </label>
            <span>HT {eur(t.ht)}</span>
            <span>TVA {eur(t.vat)}</span>
            <b>TTC {eur(t.ttc)}</b>
          </div>
          <button className="button primary full" disabled={s.busy}>
            Enregistrer le devis
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
