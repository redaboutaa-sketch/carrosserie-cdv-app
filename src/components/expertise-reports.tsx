import { isOffice } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, ChevronUp, ExternalLink, FileSearch, FileText, LockKeyhole } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { expertiseAmount, expertiseIssues, expertiseSchema, isLabor, type SavedExpertise } from "@/lib/expertise";
import { useWorkshop } from "./workshop-provider";
import { useQuotes } from "./quotes-provider";

const eur = (value: number | null) =>
  value === null ? "Non renseigné" : value.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const addedAt = (value: string) =>
  new Date(value).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const number = (value: number | null) => (value === null ? "—" : value.toLocaleString("fr-FR"));

/** Rapports validés du dossier, relus avec les droits du profil connecté. */
export function useExpertiseReports(caseId: string) {
  const w = useWorkshop();
  const s = useQuotes();
  const office = isOffice(w.role);
  const query = useQuery({
    queryKey: ["quotes", "expertises", w.user?.id, caseId],
    enabled: !DEMO_BUILD && !!w.user && office && !!caseId,
    queryFn: async ({ signal }): Promise<SavedExpertise[]> => {
      const rows: SavedExpertise[] = [];
      for (let offset = 0; ; offset += 100) {
        const result = await supabase
          .from("expertise_reports")
          .select("*")
          .eq("case_id", caseId)
          .order("created_at")
          .order("id")
          .range(offset, offset + 99)
          .abortSignal(signal);
        if (result.error) throw result.error;
        rows.push(
          ...((result.data ?? []).map((row) => ({ ...row, data: expertiseSchema.parse(row.data) })) as SavedExpertise[]),
        );
        if ((result.data?.length ?? 0) < 100) return rows;
      }
    },
  });
  return {
    reports: DEMO_BUILD ? s.demoExpertises.filter((report) => report.case_id === caseId) : (query.data ?? []),
    loading: !DEMO_BUILD && query.isLoading,
    error: !DEMO_BUILD && query.isError,
    retry: query.refetch,
  };
}

/** Ouvre l’original sans le rendre public : le lien signé est créé seulement au clic et expire après une minute. */
export async function openExpertiseOriginal(path: string) {
  const popup = window.open("", "_blank");
  if (!popup) {
    toast.error("Autorisez l’ouverture d’un nouvel onglet pour consulter l’original");
    return;
  }
  popup.opener = null;
  const { data, error } = await supabase.storage.from("dossiers").createSignedUrl(path, 60);
  if (error || !data) {
    popup.close();
    toast.error("L’original privé n’a pas pu être ouvert. Réessayez.");
    return;
  }
  popup.location.href = data.signedUrl;
}

function ReportLines({ report }: { report: SavedExpertise }) {
  const issues = expertiseIssues(report.data);
  return (
    <div className="expertise-report-detail">
      <div className="table-scroll">
        <table className="expertise-report-lines">
          <thead>
            <tr>
              <th scope="col">Type</th>
              <th scope="col">Opération et désignation</th>
              <th scope="col">Temps / qté</th>
              <th scope="col">Tarif / PU HT</th>
              <th scope="col">Total HT</th>
            </tr>
          </thead>
          <tbody>
            {report.data.lines.map((line, index) => (
              <tr key={`${report.id}-${index}`} className={line.uncertain ? "to-check" : ""}>
                <td><span className="badge neutral">{line.category}</span></td>
                <td>
                  <b>{line.label || "Désignation non renseignée"}</b>
                  <span>{[line.operation, line.reference && `Réf. ${line.reference}`].filter(Boolean).join(" · ") || "—"}</span>
                  {line.uncertain && <span className="warning-text"><AlertTriangle size={12} /> Lecture à vérifier sur l’original</span>}
                </td>
                <td>{number(line.qty)}{line.qty !== null && isLabor(line.category) ? " h" : ""}</td>
                <td>{eur(line.unit_price)}</td>
                <td>{eur(expertiseAmount(line))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {report.data.lines.length === 0 && <div className="empty-small">Aucune ligne chiffrée enregistrée dans ce rapport.</div>}
      </div>
      {issues.length > 0 && (
        <details className="expertise-report-warnings">
          <summary><AlertTriangle size={13} /> Points à vérifier ({issues.length})</summary>
          <ul>{issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

/** Consultation des rapports directement dans la fiche du dossier, sans passer par un devis. */
export function ExpertiseReports({ caseId }: { caseId: string }) {
  const { reports, loading, error, retry } = useExpertiseReports(caseId);
  const [expanded, setExpanded] = useState<string | null>(null);

  if (loading) return <div className="empty-small">Chargement des rapports d’expertise…</div>;
  if (error) {
    return (
      <div className="alert-box">
        <AlertTriangle size={18} />
        <div><b>Les rapports n’ont pas pu être chargés</b><p>Vos droits et les fichiers enregistrés restent inchangés.</p></div>
        <button type="button" className="text-button" onClick={() => void retry()}>Réessayer</button>
      </div>
    );
  }
  if (reports.length === 0) {
    return (
      <div className="empty-small expertise-empty">
        <FileSearch size={24} />
        <span>Aucun rapport d’expertise validé sur ce dossier.</span>
      </div>
    );
  }

  return (
    <section className="expertise-reports" aria-label="Rapports d’expertise du dossier">
      <div className="expertise-private-note">
        <LockKeyhole size={15} />
        <span>Les originaux restent privés. Chaque ouverture utilise un lien valable une minute.</span>
      </div>
      {reports.map((report) => {
        const isOpen = expanded === report.id;
        return (
          <article className="expertise-report-card" key={report.id}>
            <div className="expertise-report-head">
              <div>
                <span className={`badge ${report.kind === "Initial" ? "active" : "neutral"}`}>{report.kind}</span>
                <h3>{report.data.report_number ? `Rapport n° ${report.data.report_number}` : "Rapport sans numéro"}</h3>
                <p>Ajouté le {addedAt(report.created_at)} · {report.data.lines.length} ligne{report.data.lines.length > 1 ? "s" : ""}</p>
              </div>
              {report.file_path ? (
                <button type="button" className="button secondary small" onClick={() => void openExpertiseOriginal(report.file_path)}>
                  <ExternalLink size={14} /> Ouvrir l’original privé
                </button>
              ) : (
                <span className="expertise-no-file"><FileText size={13} /> {report.file_name || "Saisie manuelle, sans original"}</span>
              )}
            </div>
            <dl className="expertise-report-facts">
              <div><dt>Expert</dt><dd>{report.data.expert || "Non renseigné"}</dd></div>
              <div><dt>Date du rapport</dt><dd>{report.data.report_date || "Non renseignée"}</dd></div>
              <div><dt>Assurance</dt><dd>{report.data.insurer || "Non renseignée"}</dd></div>
              <div><dt>N° de sinistre</dt><dd>{report.data.claim_number || "Non renseigné"}</dd></div>
              <div><dt>Total HT</dt><dd>{eur(report.data.total_ht)}</dd></div>
              <div><dt>Total TTC</dt><dd>{eur(report.data.total_ttc)}</dd></div>
              <div><dt>Franchise</dt><dd>{eur(report.data.deductible)}</dd></div>
              <div><dt>Fichier</dt><dd>{report.file_name || "Aucun fichier joint"}</dd></div>
            </dl>
            <button
              type="button"
              className="expertise-report-toggle"
              aria-expanded={isOpen}
              onClick={() => setExpanded(isOpen ? null : report.id)}
            >
              {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              {isOpen ? "Masquer le chiffrage" : `Voir le chiffrage · ${report.data.lines.length} ligne${report.data.lines.length > 1 ? "s" : ""}`}
            </button>
            {isOpen && <ReportLines report={report} />}
          </article>
        );
      })}
    </section>
  );
}
