import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Camera, FileText, LoaderCircle, Send } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { preparePhoto } from "@/lib/photo";
import { useWorkshop } from "@/components/workshop-provider";
import { durationLabel, workersOf } from "@/lib/planning";
import type { Task } from "@/lib/workshop";
import { useNames } from "./people";
import { useTaskRights } from "./task-actions";
import { usePilotage } from "./use-pilotage";

const when = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

function useTaskDetail(taskId: string) {
  return useQuery({
    queryKey: ["task-detail", taskId],
    enabled: !DEMO_BUILD,
    queryFn: async () => {
      const [comments, times] = await Promise.all([
        supabase.from("task_comments").select("*").eq("task_id", taskId).order("created_at", { ascending: false }),
        supabase.from("task_time_log").select("*").eq("task_id", taskId).order("created_at", { ascending: false }),
      ]);
      if (comments.error) throw new Error(comments.error.message);
      if (times.error) throw new Error(times.error.message);
      const paths = comments.data.flatMap((c) => c.files);
      const signed = paths.length ? await supabase.storage.from("dossiers").createSignedUrls(paths, 3600) : null;
      const urls = Object.fromEntries((signed?.data ?? []).map((f) => [f.path ?? "", f.signedUrl ?? ""]));
      return { comments: comments.data, times: times.data, urls };
    },
  });
}

/** Commentaires, photos et documents : un seul envoi, utilisable d’une main sur téléphone. */
export function TaskComments({ task }: { task: Task }) {
  const w = useWorkshop();
  const q = useTaskDetail(task.id);
  const name = useNames();
  const { comment } = usePilotage();
  const { returned } = useTaskRights(task);
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);

  // Copie immédiate : vider le champ vide aussi sa liste de fichiers.
  function pick(input: HTMLInputElement) {
    const chosen = Array.from(input.files ?? []);
    input.value = "";
    setFiles((f) => [...f, ...chosen].slice(0, 10));
  }

  async function send() {
    setSending(true);
    try {
      const paths: string[] = [];
      for (const file of files) {
        const pdf = file.type === "application/pdf";
        if (pdf && file.size > 10 * 1024 * 1024) throw new Error("Le fichier doit faire moins de 10 Mo");
        const blob = pdf ? file : (await preparePhoto(file)).full;
        const path = `${task.case_id}/interventions/${task.id}/${crypto.randomUUID()}.${pdf ? "pdf" : "jpg"}`;
        const { error } = await supabase.storage.from("dossiers").upload(path, blob, { contentType: pdf ? "application/pdf" : "image/jpeg" });
        if (error) throw new Error("Le fichier n’a pas pu être envoyé. Vérifiez la connexion puis réessayez.");
        paths.push(path);
      }
      if (await comment(task.id, body, paths)) {
        setBody("");
        setFiles([]);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "L’envoi a échoué");
    } finally {
      setSending(false);
    }
  }

  if (DEMO_BUILD) return <div className="empty-small">Les commentaires et photos sont disponibles dans l’application réelle.</div>;
  return (
    <div className="pil-journal">
      {!returned && (
        <form
          className="pil-composer"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <textarea aria-label="Commentaire" placeholder="Écrire un commentaire pour l’équipe…" rows={2} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
          {files.length > 0 && <p className="form-hint">{files.length} fichier(s) à envoyer · <button type="button" className="text-button" onClick={() => setFiles([])}>Retirer</button></p>}
          <div className="edl-photo-buttons">
            <label className="button secondary">
              <Camera size={18} /> Photo
              <input type="file" accept="image/*" capture="environment" aria-label="Prendre une photo" onChange={(e) => pick(e.currentTarget)} />
            </label>
            <label className="button secondary">
              <FileText size={18} /> Fichier
              <input type="file" multiple accept="image/*,application/pdf" aria-label="Joindre des fichiers" onChange={(e) => pick(e.currentTarget)} />
            </label>
            <button className="button primary" disabled={sending || w.busy || (!body.trim() && !files.length)}>
              {sending ? <LoaderCircle className="edl-spin" size={18} /> : <Send size={18} />} Envoyer
            </button>
          </div>
        </form>
      )}
      {q.isError && <div className="empty-small">Les commentaires n’ont pas pu être chargés.</div>}
      {q.data?.comments.map((c) => (
        <article key={c.id} className="pil-comment">
          <header><b>{name(c.author_id)}</b><span>{when(c.created_at)}</span></header>
          {c.body && <p>{c.body}</p>}
          {c.files.length > 0 && (
            <div className="pil-files">
              {c.files.map((f) =>
                f.endsWith(".pdf") ? (
                  <a key={f} className="button secondary small" href={q.data.urls[f] ?? ""} target="_blank" rel="noreferrer"><FileText size={15} /> Document PDF</a>
                ) : (
                  <a key={f} href={q.data.urls[f] ?? ""} target="_blank" rel="noreferrer"><img src={q.data.urls[f] ?? ""} alt={`Photo de ${name(c.author_id)}`} loading="lazy" /></a>
                ),
              )}
            </div>
          )}
        </article>
      ))}
      {q.data && !q.data.comments.length && <div className="empty-small">Aucun commentaire pour le moment.</div>}
    </div>
  );
}

/** Temps par personne et corrections motivées. Un technicien n’y voit que le sien. */
export function TaskTimes({ task }: { task: Task }) {
  const w = useWorkshop();
  const q = useTaskDetail(task.id);
  const name = useNames();
  const { correctTime } = usePilotage();
  const { lead } = useTaskRights(task);
  const [person, setPerson] = useState<string | null>(null);
  const [minutes, setMinutes] = useState("");
  const [reason, setReason] = useState("");
  if (DEMO_BUILD) return <div className="empty-small">Le détail des temps est disponible dans l’application réelle.</div>;
  const rows = q.data?.times ?? [];
  const people = [...new Set([...workersOf(task), ...rows.flatMap((r) => (r.person_id ? [r.person_id] : []))])].filter((id) => lead || id === w.user?.id || rows.some((r) => r.person_id === id));
  const total = (id: string) => rows.filter((r) => r.person_id === id).reduce((s, r) => s + r.seconds, 0);
  return (
    <div className="pil-times">
      {people.map((id) => (
        <div className="pil-time-row" key={id}>
          <b>{name(id)}</b>
          <span>{durationLabel(total(id) / 60)}</span>
          {lead && (
            <button className="text-button" onClick={() => { setPerson(person === id ? null : id); setMinutes(String(Math.round(total(id) / 60))); setReason(""); }}>
              {person === id ? "Fermer" : "Corriger"}
            </button>
          )}
          {person === id && (
            <form
              className="task-edit"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await correctTime(task.id, id, Number(minutes), reason)) setPerson(null);
              }}
            >
              <div className="form-grid">
                <label className="form-field"><span>Temps réel (minutes)</span><input type="number" inputMode="numeric" min={0} max={60000} required value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
                <label className="form-field"><span>Motif de la correction <b>*</b></span><input required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
              </div>
              <button className="button primary small" disabled={w.busy}>Enregistrer la correction</button>
            </form>
          )}
        </div>
      ))}
      {rows.length > 0 && (
        <details className="pil-more">
          <summary>Détail des périodes ({rows.length})</summary>
          {rows.map((r) => (
            <p key={r.id} className="pil-period">
              {when(r.started_at ?? r.created_at)} · {name(r.person_id)} · {r.seconds < 0 ? "−" : ""}{durationLabel(Math.abs(r.seconds) / 60)}
              {r.kind === "correction" ? ` · correction par ${name(r.actor_id)} : ${r.reason}` : r.reason ? ` · ${r.reason}` : ""}
            </p>
          ))}
        </details>
      )}
      {!people.length && <div className="empty-small">Aucun temps enregistré.</div>}
    </div>
  );
}
