import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Camera, ShieldCheck, ThumbsDown } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isLead } from "@/lib/roles";
import { useWorkshop } from "@/components/workshop-provider";
import { caseStatus, CONTROL, READY, type Case } from "@/lib/workshop";
import { workersOf } from "@/lib/planning";
import { PersonOptions, useNames } from "./people";
import { usePilotage } from "./use-pilotage";

const when = (iso: string) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

function useChecks(caseId: string) {
  return useQuery({
    queryKey: ["quality-checks", caseId],
    enabled: !DEMO_BUILD,
    queryFn: async () => {
      const { data, error } = await supabase.from("quality_checks").select("*").eq("case_id", caseId).order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      const paths = data.flatMap((c) => c.files);
      const signed = paths.length ? await supabase.storage.from("dossiers").createSignedUrls(paths, 3600) : null;
      return { checks: data, urls: Object.fromEntries((signed?.data ?? []).map((f) => [f.path ?? "", f.signedUrl ?? ""])) };
    },
  });
}

function QualityHistory({ caseId }: { caseId: string }) {
  const name = useNames();
  const q = useChecks(caseId);
  if (q.isError) return <p className="form-hint">L’historique des contrôles n’a pas pu être chargé.</p>;
  if (!q.data?.checks.length) return null;
  return (
    <details className="pil-more" open={!q.data.checks[0]!.conforming}>
      <summary>Historique des contrôles ({q.data.checks.length})</summary>
      {q.data.checks.map((k) => (
        <article key={k.id} className="pil-comment">
          <header><b className={k.conforming ? "success-text" : "warning-text"}>{k.conforming ? "Conforme" : "Non conforme"}</b><span>{when(k.created_at)} · {name(k.actor_id)}</span></header>
          {k.notes && <p>{k.notes}</p>}
          {k.participated && <p className="warning-text">Contrôle fait par une personne ayant participé aux travaux{k.participation_reason ? ` : ${k.participation_reason}` : ""}</p>}
          {k.files.length > 0 && (
            <div className="pil-files">
              {k.files.map((f) => <a key={f} href={q.data.urls[f] ?? ""} target="_blank" rel="noreferrer"><img src={q.data.urls[f] ?? ""} alt="Photo du contrôle qualité" loading="lazy" /></a>)}
            </div>
          )}
        </article>
      ))}
    </details>
  );
}

/** Contrôle qualité du véhicule. Conforme : prêt à restituer et client prévenu. Non conforme : les travaux reprennent, sans e-mail. */
export function QualityPanel({ c, hint }: { c: Case; hint?: string | undefined }) {
  const w = useWorkshop();
  const name = useNames();
  const { quality } = usePilotage();
  const [refusing, setRefusing] = useState(false);
  const [notes, setNotes] = useState("");
  const [participation, setParticipation] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [reopen, setReopen] = useState<string[]>([]);
  const [corrective, setCorrective] = useState(false);
  const [fix, setFix] = useState({ title: "", category: "", assignee_id: "", planned_minutes: "60" });
  const status = caseStatus(c, w.data.tasks);
  const lead = DEMO_BUILD || isLead(w.role);
  const tasks = w.data.tasks.filter((t) => t.case_id === c.id);
  const category = fix.category || tasks[0]?.category || w.data.categories[0] || "";
  const tookPart = !DEMO_BUILD && !!w.user && tasks.some((t) => workersOf(t).includes(w.user!.id));
  const told = c.ready_email_status === "Envoyé";
  if (status !== CONTROL && status !== READY) return c.returned_at || !tasks.length ? null : <QualityHistory caseId={c.id} />;

  // Copie immédiate : vider le champ vide aussi sa liste de fichiers.
  function pick(input: HTMLInputElement) {
    const chosen = Array.from(input.files ?? []);
    input.value = "";
    setPhotos((f) => [...f, ...chosen].slice(0, 10));
  }
  async function send(ok: boolean) {
    if (ok && !window.confirm(told ? "Valider le contrôle ? Le client a déjà été prévenu : aucun nouvel e-mail ne partira." : "Valider le contrôle ? Le client recevra l’e-mail « véhicule prêt ».")) return;
    const done = await quality(c.id, ok, notes.trim(), photos, ok ? undefined : { reopen, create: corrective ? { ...fix, category, title: fix.title.trim(), priority: "haute" } : null }, participation.trim());
    if (!done) return;
    setRefusing(false);
    setNotes("");
    setPhotos([]);
    setReopen([]);
    setCorrective(false);
  }
  const incomplete = notes.trim().length < 3 || (!reopen.length && !(corrective && fix.title.trim()));

  return (
    <section className={`pil-quality ${status === READY ? "ok" : ""}`} aria-label="Contrôle qualité">
      <header>
        <ShieldCheck size={22} />
        <div>
          <b>{status === READY ? "Contrôle qualité conforme" : "Contrôle qualité à faire"}</b>
          <p>
            {status === READY
              ? `${when(c.quality_checked_at!)} · ${name(c.quality_checked_by)}${c.quality_notes ? ` · ${c.quality_notes}` : ""}`
              : lead
                ? "Vérifiez le véhicule. Le client n’est prévenu qu’après un contrôle conforme."
                : "Le chef d’atelier ou l’administrateur doit contrôler le véhicule avant que le client soit prévenu."}
          </p>
        </div>
        {lead && status === READY && !refusing && <button type="button" className="text-button" onClick={() => setRefusing(true)}>Signaler une non-conformité</button>}
      </header>
      {told && status === CONTROL && (
        <div className="alert-box"><AlertTriangle size={18} /><div><b>Le client a déjà reçu l’e-mail « véhicule prêt »</b><p>Aucun second e-mail ne partira. Prévenez-le par téléphone si la date change.</p></div></div>
      )}
      {lead && (status === CONTROL || refusing) && (
        <div className="pil-form">
          <label className="form-field">
            <span>{refusing ? <>Motif de la non-conformité <b>*</b></> : "Remarques (facultatif)"}</span>
            <textarea rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <div className="edl-photo-buttons">
            <label className="button secondary">
              <Camera size={18} /> {photos.length ? `${photos.length} photo(s) à joindre` : "Ajouter des photos"}
              <input type="file" multiple accept="image/*" aria-label="Photos du contrôle qualité" onChange={(e) => pick(e.currentTarget)} />
            </label>
            {photos.length > 0 && <button type="button" className="text-button" onClick={() => setPhotos([])}>Retirer</button>}
          </div>
          {refusing && (
            <>
              <fieldset className="pil-checks">
                <legend>Que faut-il reprendre ?</legend>
                {tasks.map((t) => (
                  <label key={t.id}><input type="checkbox" checked={reopen.includes(t.id)} onChange={() => setReopen((l) => (l.includes(t.id) ? l.filter((x) => x !== t.id) : [...l, t.id]))} /> Rouvrir « {t.title} » · {name(t.assignee_id)}</label>
                ))}
                <label><input type="checkbox" checked={corrective} onChange={(e) => setCorrective(e.target.checked)} /> Créer une intervention corrective</label>
              </fieldset>
              {corrective && (
                <div className="form-grid">
                  <label className="form-field"><span>Travail correctif <b>*</b></span><input maxLength={200} value={fix.title} placeholder="Ex. Reprendre le vernis" onChange={(e) => setFix({ ...fix, title: e.target.value })} /></label>
                  <label className="form-field"><span>Catégorie</span><select value={category} onChange={(e) => setFix({ ...fix, category: e.target.value })}>{[...new Set([category, ...w.data.categories])].map((x) => <option key={x}>{x}</option>)}</select></label>
                  <label className="form-field"><span>Technicien</span><select value={fix.assignee_id} onChange={(e) => setFix({ ...fix, assignee_id: e.target.value })}><option value="">À affecter plus tard</option><PersonOptions task={{ category, planned_start: null }} /></select></label>
                  <label className="form-field"><span>Durée estimée (minutes)</span><input type="number" inputMode="numeric" min={15} max={6000} step={15} value={fix.planned_minutes} onChange={(e) => setFix({ ...fix, planned_minutes: e.target.value })} /></label>
                </div>
              )}
            </>
          )}
          {tookPart && !refusing && (
            <div className="alert-box">
              <AlertTriangle size={18} />
              <div>
                <b>Vous avez participé aux travaux de ce véhicule</b>
                <p>Un contrôle par une autre personne est préférable. Sinon, indiquez pourquoi vous le réalisez vous-même.</p>
                <label className="form-field"><span>Justification <b>*</b></span><input maxLength={500} value={participation} placeholder="Ex. seul responsable présent aujourd’hui" onChange={(e) => setParticipation(e.target.value)} /></label>
              </div>
            </div>
          )}
          {hint && !refusing && <p className="form-hint">{hint}</p>}
          <div className="pil-actions">
            {refusing ? (
              <>
                <button type="button" className="button secondary" onClick={() => setRefusing(false)}>Annuler</button>
                <button type="button" className="button primary" disabled={w.busy || incomplete} onClick={() => void send(false)}>Enregistrer la non-conformité</button>
              </>
            ) : (
              <>
                <button type="button" className="button secondary" disabled={w.busy} onClick={() => setRefusing(true)}><ThumbsDown size={18} /> Non conforme</button>
                <button type="button" className="button success" disabled={w.busy || !!hint || (tookPart && participation.trim().length < 5)} onClick={() => void send(true)}><ShieldCheck size={18} /> Conforme{told ? "" : ", prévenir le client"}</button>
              </>
            )}
          </div>
        </div>
      )}
      <QualityHistory caseId={c.id} />
    </section>
  );
}
