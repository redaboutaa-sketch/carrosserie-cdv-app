import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { CalendarCheck, CalendarClock, FileText, KeyRound, Lock } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isBilling, isSupervisor } from "@/lib/roles";
import { eur } from "@/lib/parts";
import type { Facts, Journey } from "@/lib/journey";
import { quoteStateLabels, receptionSlot } from "@/lib/reception";
import { demoAction, isExpected, NO_RECEPTION, quoteAccepted, type Case } from "@/lib/workshop";
import { useWorkshop } from "@/components/workshop-provider";

export const visitLabel = (iso: string) => new Date(iso).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const inputValue = (iso?: string | null) => (iso ? new Date(Date.parse(iso) - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "");

/** « Réceptionner le véhicule » : actif seulement quand le devis de ce dossier est accepté. La base revérifie. */
export function ReceiveButton({ c, small, primary = true }: { c: Case; small?: boolean; primary?: boolean }) {
  const w = useWorkshop();
  const navigate = useNavigate();
  if (!isExpected(c) || !(DEMO_BUILD || isSupervisor(w.role))) return null;
  const ok = quoteAccepted(c);
  return (
    <button type="button" className={`button ${primary ? "primary" : "secondary"}${small ? " small" : ""}`} disabled={!ok || w.busy} title={ok ? undefined : NO_RECEPTION}
      onClick={(e) => { e.stopPropagation(); if (DEMO_BUILD) void w.run(async () => undefined, (d, now) => demoAction(d, "receive", c.id, {}, now), "Véhicule réceptionné").catch(() => undefined); else void navigate({ to: "/reception", search: { case: c.id } }); }}>
      {ok ? <KeyRound size={16} /> : <Lock size={15} />} Réceptionner le véhicule
    </button>
  );
}

/** Rendez-vous d’estimation, ou de réception : provisoire avant l’accord, confirmé après. */
export function VisitForm({ c, kind, onDone }: { c: Case; kind: "estimation" | "reception"; onDone: () => void }) {
  const w = useWorkshop();
  const [at, setAt] = useState(inputValue(kind === "estimation" ? c.estimate_at : c.reception_at));
  const accepted = quoteAccepted(c);
  const had = kind === "estimation" ? c.estimate_at : c.reception_at;
  const save = async (value: string) => {
    const iso = value ? new Date(value).toISOString() : null;
    const confirm = kind === "reception" && accepted && !!iso;
    try {
      await w.run(
        () => supabase.rpc("plan_visit", { p_case: c.id, p_kind: kind, p_at: iso as string, p_confirm: confirm }),
        (d, now) => demoAction(d, "visit", c.id, { kind, at: iso ?? "", confirm: String(confirm) }, now),
        !iso ? "Rendez-vous retiré" : kind === "estimation" ? "Rendez-vous d’estimation enregistré" : confirm ? "Réception planifiée" : "Créneau provisoire enregistré",
      );
      onDone();
    } catch { /* erreur déjà affichée */ }
  };
  return (
    <form className="pil-form rec-visit" onSubmit={(e) => { e.preventDefault(); void save(at); }}>
      <label className="form-field"><span>{kind === "estimation" ? "Rendez-vous d’estimation" : accepted ? "Date et heure de la réception" : "Créneau provisoire de réception"} <b>*</b></span><input type="datetime-local" required value={at} onChange={(e) => setAt(e.target.value)} /></label>
      {kind === "estimation" ? <p className="form-hint">Le client vient montrer les dommages : le véhicule n’entre pas à l’atelier.</p> : !accepted && <p className="form-hint">Créneau réservé sans engagement : il ne permet pas de réceptionner le véhicule avant l’accord sur le devis.</p>}
      <div className="pil-actions">
        <button type="button" className="button secondary small" onClick={onDone}>Annuler</button>
        {had && <button type="button" className="button secondary small" disabled={w.busy} onClick={() => void save("")}>Retirer le rendez-vous</button>}
        <button className="button primary small" disabled={w.busy || !at}>{kind === "estimation" ? "Enregistrer" : accepted ? "Confirmer la réception" : "Réserver ce créneau"}</button>
      </div>
    </form>
  );
}

/** Tout ce qui décide de l’entrée du véhicule : devis, accord, rendez-vous. Affiché tant que le véhicule n’est pas reçu. */
export function ReceptionGate({ c, f, next, planning, quote }: { c: Case; f: Facts; next: Journey["next"]; planning?: boolean; quote: () => void }) {
  const w = useWorkshop();
  const [form, setForm] = useState<"estimation" | "reception" | null>(planning ? "reception" : null);
  if (!isExpected(c)) return null;
  const desk = DEMO_BUILD || isSupervisor(w.role);
  const state = c.quote_state ?? "aucun";
  const ok = quoteAccepted(c) && (f.gate?.allowed ?? true);
  const slot = receptionSlot(c);
  const q = f.current;
  return (
    <section className={`section-card rec-gate ${ok ? "ok" : ""}`} aria-label="Devis et réception">
      <div className="section-row"><h2>{ok ? <CalendarCheck size={18} /> : <Lock size={18} />} Devis et réception</h2><span className={`badge ${ok ? "success" : state === "refuse" || state === "expire" ? "warning" : "neutral"}`}>Devis : {quoteStateLabels[state].toLowerCase()}</span></div>
      <dl>
        <div><dt>Devis</dt><dd>{q ? `${q.number}${q.version > 1 ? ` · version ${q.version}` : ""}` : c.quote_reference || "Aucun"}</dd></div>
        {q?.amount != null && <div><dt>Montant TTC</dt><dd>{eur(q.amount)}</dd></div>}
        {ok ? <div><dt>Accepté le</dt><dd>{c.quote_validated_at ? new Date(c.quote_validated_at).toLocaleDateString("fr-FR") : "—"}{q?.accepted_name ? ` par ${q.accepted_name}` : ""}</dd></div>
          : q && ["envoye", "finalise", "brouillon"].includes(state) && <div><dt>Valable jusqu’au</dt><dd>{new Date(`${q.valid_until}T12:00:00`).toLocaleDateString("fr-FR")}</dd></div>}
        <div><dt>Réception</dt><dd>{slot === "confirme" ? `Confirmée · ${visitLabel(c.reception_at!)}` : slot === "provisoire" ? `Provisoire · ${visitLabel(c.reception_at!)}` : slot === "bloque" ? `Rendez-vous bloqué · ${visitLabel(c.reception_at!)}` : ok ? "À planifier" : "Impossible pour l’instant"}</dd></div>
        {c.estimate_at && <div><dt>Estimation</dt><dd>{visitLabel(c.estimate_at)}</dd></div>}
      </dl>
      {!ok && <p className="rec-blocked" role="status">{quoteAccepted(c) && f.gate?.message ? f.gate.message : NO_RECEPTION}</p>}
      {desk && (form ? <VisitForm key={form} c={c} kind={form} onDone={() => setForm(null)} /> : (
        <div className="dos-buttons">
          {ok && <button type="button" className={`button ${slot === "confirme" ? "secondary" : "primary"} small`} onClick={() => setForm("reception")}><CalendarClock size={16} /> {slot === "confirme" ? "Déplacer la réception" : slot === "provisoire" ? "Confirmer la réception" : "Planifier la réception"}</button>}
          <ReceiveButton c={ok ? c : { ...c, quote_state: ok ? c.quote_state! : state === "accepte" ? "annule" : state }} small primary={slot === "confirme"} />
          {!ok && (DEMO_BUILD || isBilling(w.role)) && next?.tab === "devis" && <button type="button" className="button primary small" onClick={quote}><FileText size={15} /> {next.label}</button>}
          {!ok && <button type="button" className="text-button" onClick={() => setForm("reception")}>{c.reception_at ? "Modifier le créneau provisoire" : "Réserver un créneau provisoire"}</button>}
          <button type="button" className="text-button" onClick={() => setForm("estimation")}>{c.estimate_at ? "Modifier l’estimation" : "Planifier une estimation"}</button>
        </div>
      ))}
    </section>
  );
}
