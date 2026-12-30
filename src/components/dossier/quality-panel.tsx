import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ListChecks } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isAdmin, isOffice } from "@/lib/roles";
import { careModes, checkStatus, entityLabels, fixTarget, gateLabels, nextGate, phoneLabel, statusText, type CaseQuality, type Check, type Claim, type Entity } from "@/lib/quality";
import type { Case } from "@/lib/workshop";
import { useWorkshop } from "@/components/workshop-provider";
import { useRegistry } from "@/components/registry-provider";
import { Input, focusField } from "@/components/registry-fields";
import { Modal } from "@/components/workshop-dialogs";

const refresh = (qc: ReturnType<typeof useQueryClient>) => Promise.all([["case-quality"], ["atelier"], ["quotes"], ["quality-board"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
/** Champs du dossier que l’on complète ici même ; les autres se saisissent à leur étape. */
const here = ["customer_id", "care_mode", "damage", "claim.insurer", "claim.number", "claim.date", "claim.split", "claim.approval"];
const elsewhere: Record<string, { onglet?: "documents" | "interventions" | "controle" | "facturation" | "reception"; label: string }> = {
  reason: { label: "Modifier le motif" }, photos: { onglet: "documents", label: "Ajouter une photo" }, tasks: { onglet: "interventions", label: "Affecter" },
  quality: { onglet: "controle", label: "Ouvrir le contrôle" }, billing: { onglet: "facturation", label: "Voir la facturation" }, mileage: { onglet: "reception", label: "Ouvrir la réception" },
};

/** Lien direct vers l’information qui manque. */
export function FixLink({ issue, caseId, done }: { issue: { entity?: string | undefined; field?: string | undefined }; caseId: string; done?: () => void }) {
  const w = useWorkshop();
  const [open, setOpen] = useState(false);
  const c = w.data.cases.find((x) => x.id === caseId);
  if (!c || !issue.entity || !issue.field) return null;
  const target = fixTarget({ entity: issue.entity, field: issue.field }, c);
  const click = done ? { onClick: done } : {};
  if (target) return <Link className="text-button" {...target} {...click}>Compléter</Link>;
  if (issue.entity === "dossier" && here.includes(issue.field))
    return <><button type="button" className="text-button" onClick={() => setOpen(true)}>Compléter</button>{open && <CaseInfoDialog c={c} champ={issue.field} close={() => setOpen(false)} />}</>;
  const tab = elsewhere[issue.field];
  if (tab) return <Link className="text-button" to="/dossiers/$id" params={{ id: c.id }} search={{ onglet: tab.onglet }} {...click}>{tab.label}</Link>;
  return issue.field === "vehicle_id" ? <Link className="text-button" to="/vehicules" search={{ q: c.plate }} {...click}>Ouvrir les fiches véhicules</Link> : null;
}

export function CaseInfoDialog({ c, champ, close }: { c: Case; champ?: string; close: () => void }) {
  const w = useWorkshop(), office = isOffice(w.role);
  const claim = useQuery({
    queryKey: ["case-quality", "claim", c.id],
    enabled: office,
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("case_claims").select("data").eq("case_id", c.id).maybeSingle();
      if (error) throw error;
      return (data?.data ?? {}) as Claim;
    },
  });
  return (
    <Modal wide title="Prise en charge et dommages" description="Ces informations restent dans le dossier. Les techniciens ne voient pas l’assurance." close={close}>
      {office && claim.isError ? <p className="qd-error">Les informations d’assurance n’ont pas pu être chargées.</p> : office && !claim.data ? <p className="form-hint">Chargement…</p> : <InfoForm c={c} start={claim.data ?? {}} office={office} champ={champ} close={close} />}
    </Modal>
  );
}
function InfoForm({ c, start, office, champ, close }: { c: Case; start: Claim; office: boolean; champ?: string | undefined; close: () => void }) {
  const r = useRegistry(), qc = useQueryClient(), root = useRef<HTMLFormElement>(null);
  const [v, setV] = useState({ customer_id: c.customer_id ?? "", care_mode: c.care_mode ?? "", care_note: c.care_note ?? "", damage: c.damage ?? "" });
  const [claim, setClaim] = useState<Claim>(start);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const t = champ ? setTimeout(() => focusField(root.current, champ === "claim.split" ? "claim.deductible" : champ), 120) : undefined;
    return () => clearTimeout(t);
  }, [champ]);
  const insured = office && ["assurance", "mixte"].includes(v.care_mode);
  const today = new Date().toLocaleDateString("sv-SE");
  const errors: Record<string, string> = {
    ...(v.care_mode === "autre" && v.care_note.trim().length < 5 ? { care_note: "Précisez qui prend en charge (5 caractères au moins)" } : {}),
    ...(insured && claim.date && claim.date > today ? { "claim.date": "La date du sinistre ne peut pas être future" } : {}),
    ...(insured && claim.approval === "recu" && (claim.approval_ref ?? "").trim().length < 3 ? { "claim.approval_ref": "Indiquez la référence de l’accord reçu" } : {}),
  };
  const save = async () => {
    setShown(true);
    const first = Object.keys(errors)[0];
    if (first) return void focusField(root.current, first);
    setBusy(true);
    const amount = (x: unknown) => (x === undefined || x === "" ? undefined : Number(String(x).replace(",", ".")));
    const { error } = await supabase.rpc("save_case_quality", {
      p_case: c.id,
      p_data: { care_mode: v.care_mode, care_note: v.care_note, damage: v.damage, ...(v.customer_id ? { customer_id: v.customer_id } : {}), ...(insured ? { claim: JSON.parse(JSON.stringify({ ...claim, deductible: amount(claim.deductible), covered: amount(claim.covered) })) } : {}) },
    });
    setBusy(false);
    if (error) return void toast.error(error.message);
    toast.success("Dossier mis à jour");
    await refresh(qc);
    close();
  };
  const field = (k: keyof Claim, label: string, more: { type?: string; hint?: string; placeholder?: string } = {}) => (
    <Input label={label} name={`claim.${k}`} error={shown ? errors[`claim.${k}`] : undefined} hint={more.hint}>
      {(f) => <input {...f} type={more.type ?? "text"} {...(more.type === "date" ? { max: today } : {})} {...(["deductible", "covered"].includes(k) ? { inputMode: "decimal" as const } : {})} maxLength={200} placeholder={more.placeholder} value={claim[k] ?? ""} onChange={(e) => setClaim({ ...claim, [k]: e.target.value })} />}
    </Input>
  );
  return (
    <form ref={root} noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="form-grid">
        <Input label="Client du dossier" name="customer_id" required hint={c.customer_id ? undefined : `Le dossier est au nom de « ${c.client_name} ». Confirmez sa fiche`}>
          {(f) => <select {...f} value={v.customer_id} onChange={(e) => setV({ ...v, customer_id: e.target.value })}><option value="">Choisir la fiche client</option>{r.data.customers.map((k) => <option key={k.id} value={k.id}>{k.name}{k.phone ? ` · ${phoneLabel(k.phone)}` : ""}</option>)}</select>}
        </Input>
        <Input label="Qui prend en charge les réparations ?" name="care_mode" required>
          {(f) => <select {...f} value={v.care_mode} onChange={(e) => setV({ ...v, care_mode: e.target.value })}><option value="">À préciser</option>{Object.entries(careModes).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
        </Input>
        {v.care_mode === "autre" && <Input label="Précision" name="care_note" required error={shown ? errors["care_note"] : undefined}>{(f) => <input {...f} maxLength={500} value={v.care_note} onChange={(e) => setV({ ...v, care_note: e.target.value })} />}</Input>}
      </div>
      <Input label="Description des dommages" name="damage" hint="Demandée avant de finaliser un devis de carrosserie, avec au moins une photo">{(f) => <textarea {...f} rows={3} maxLength={4000} placeholder="Ex. aile avant gauche enfoncée, optique fissuré" value={v.damage} onChange={(e) => setV({ ...v, damage: e.target.value })} />}</Input>
      {insured && (
        <>
          <h3>Assurance</h3>
          <div className="form-grid">
            {field("insurer", "Compagnie d’assurance")}{field("number", "N° de sinistre")}{field("date", "Date du sinistre", { type: "date" })}{field("policy", "N° de contrat")}
            {field("expert", "Expert ou cabinet")}{field("expert_contact", "Coordonnées de l’expert")}
            <Input label="Rapport d’expertise" name="claim.report">{(f) => <select {...f} value={claim.report ?? ""} onChange={(e) => setClaim({ ...claim, report: e.target.value })}><option value="">Non précisé</option><option value="attendu">Attendu</option><option value="recu">Reçu</option></select>}</Input>
            <Input label="Accord de prise en charge" name="claim.approval" hint="Demandé avant de démarrer les travaux">{(f) => <select {...f} value={claim.approval ?? ""} onChange={(e) => setClaim({ ...claim, approval: e.target.value })}><option value="">Non précisé</option><option value="attendu">Attendu</option><option value="recu">Reçu</option><option value="refuse">Refusé</option></select>}</Input>
            {claim.approval === "recu" && field("approval_ref", "Référence de l’accord")}
            {field("deductible", "Franchise (€)", { hint: "0 s’il n’y en a pas" })}{field("covered", "Part réglée par l’assurance (€ TTC)")}
          </div>
        </>
      )}
      <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button></div>
    </form>
  );
}

const rank = { bloquant: 0, exception: 1, tiers: 2, a_completer: 3, complet: 4, sans_objet: 5 } as const;
export function CaseQualityPanel({ c }: { c: Case }) {
  const w = useWorkshop(), qc = useQueryClient();
  const [edit, setEdit] = useState(false);
  const [ask, setAsk] = useState<Check | null>(null);
  const q = useQuery({
    queryKey: ["case-quality", c.id, w.user?.id],
    enabled: !DEMO_BUILD,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("case_quality", { p_case: c.id });
      if (error) throw error;
      return data as unknown as CaseQuality;
    },
  });
  if (DEMO_BUILD) return null;
  if (q.isError) return <section className="section-card"><p className="form-hint">La qualité des données n’a pas pu être vérifiée. <button type="button" className="text-button" onClick={() => void q.refetch()}>Réessayer</button></p></section>;
  if (!q.data) return null;
  const next = nextGate(c, w.data.tasks.some((t) => t.case_id === c.id && t.status !== "À faire"));
  const rows = q.data.checks.map((k) => ({ ...k, status: checkStatus(k, next) })).sort((a, b) => rank[a.status] - rank[b.status] || a.gate - b.gate);
  const open = rows.filter((k) => !["complet", "sans_objet"].includes(k.status)), done = rows.filter((k) => k.status === "complet");
  const blocking = open.filter((k) => k.status === "bloquant" || (k.status === "tiers" && k.gate > 0 && k.gate <= next)).length, closed = !!(c.returned_at || c.closed_at);
  const revoke = async (id: string) => {
    const { error } = await supabase.rpc("revoke_exception", { p_id: id });
    if (error) return void toast.error(error.message);
    await refresh(qc);
  };
  const line = (k: (typeof rows)[number]) => (
    <li key={k.code}>
      <div><b>{entityLabels[k.entity as Entity]} · {k.label}</b><p>{k.status === "complet" ? "Renseigné" : k.exception ? `Exception : ${k.exception}` : k.message}{k.status !== "complet" && k.gate > next ? ` · demandé à l’étape « ${gateLabels[k.gate]} »` : ""}</p></div>
      <span className={`qd-badge ${k.status}`}>{statusText[k.status]}</span>
      {!closed && ["bloquant", "a_completer", "tiers"].includes(k.status) && !["devis.accepte", "client.email_verifie"].includes(k.code) && <FixLink issue={k} caseId={c.id} />}
      {!closed && k.derogable && ["bloquant", "a_completer", "tiers"].includes(k.status) && isAdmin(w.role) && <button type="button" className="text-button" onClick={() => setAsk(k)}>Accorder une exception</button>}
      {!closed && k.status === "exception" && k.exception_id && isAdmin(w.role) && <button type="button" className="text-button" onClick={() => void revoke(k.exception_id!)}>Retirer</button>}
    </li>
  );
  return (
    <section className="section-card qd" aria-label="Qualité et complétude des données">
      <div className="qd-head">
        <span className="qd-score">{q.data.score ?? "—"}<small> %</small></span>
        <div>
          <h2><ListChecks size={16} /> Qualité et complétude des données</h2>
          <p>{blocking ? `${blocking} point${blocking > 1 ? "s" : ""} à régler avant l’étape « ${gateLabels[next]} »` : `Rien ne manque pour l’étape « ${gateLabels[next]} »`}</p>
        </div>
        {!closed && <button type="button" className="button secondary small" onClick={() => setEdit(true)}>Prise en charge et dommages</button>}
      </div>
      <div className="qd-bar" role="img" aria-label={`Indice de qualité : ${q.data.score ?? 0} %`}><i style={{ width: `${q.data.score ?? 0}%` }} /></div>
      {q.data.grace && <p className="qd-old">Ce véhicule était déjà à l’atelier lors de la mise en place des contrôles : les manques sont signalés sans arrêter les travaux.</p>}
      {open.length > 0 && <ul className="qd-list">{open.slice(0, 6).map(line)}</ul>}
      {(open.length > 6 || done.length > 0) && <details className="pil-more"><summary>{open.length > 6 ? `${open.length - 6} autres points et ` : ""}{done.length} informations complètes</summary><ul className="qd-list">{[...open.slice(6), ...done].map(line)}</ul></details>}
      {edit && <CaseInfoDialog c={c} close={() => setEdit(false)} />}
      {ask && <ExceptionDialog c={c} k={ask} close={() => setAsk(null)} />}
    </section>
  );
}

function ExceptionDialog({ c, k, close }: { c: Case; k: Check; close: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      let proof = "";
      if (file) {
        proof = `${c.id}/exception-${crypto.randomUUID()}.${/\.(pdf|jpe?g|png|webp)$/i.exec(file.name)?.[1]?.toLowerCase() ?? "pdf"}`;
        const up = await supabase.storage.from("dossiers").upload(proof, file);
        if (up.error) throw up.error;
      }
      const { error } = await supabase.rpc("grant_exception", { p_case: c.id, p_rule: k.code, p_reason: reason, p_proof: proof });
      if (error) throw error;
      toast.success("Exception enregistrée dans le journal du dossier");
      await refresh(qc);
      close();
    } catch (e) {
      toast.error((e as { message?: string }).message ?? "L’exception n’a pas pu être enregistrée");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`Exception · ${k.label}`} description="L’exception ne vaut que pour ce dossier. Votre nom, la date et le motif sont conservés." close={close}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Input label="Motif" name="reason" required hint="10 caractères au moins">{(f) => <textarea {...f} rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />}</Input>
        <Input label="Justificatif (facultatif)" name="proof" hint="PDF ou photo">{(f) => <input {...f} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}</Input>
        <div className="modal-actions"><button type="button" className="button secondary" onClick={close}>Annuler</button><button className="button primary" disabled={busy || reason.trim().length < 10}>Accorder l’exception</button></div>
      </form>
    </Modal>
  );
}
