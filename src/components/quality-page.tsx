import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { isBilling, isLead } from "@/lib/roles";
import { dimensionLabels, entityLabels, filterBoard, gateLabels, type Board, type BoardRow, type Entity } from "@/lib/quality";
import { WorkshopShell } from "./workshop-shell";
import { useWorkshop } from "./workshop-provider";

export type QualitySearch = { objet?: string | undefined; regle?: string | undefined; q?: string | undefined };
const pct = (n: number | null | undefined) => (n == null ? "—" : `${n} %`);
const Bar = ({ value }: { value: number }) => <div className="qd-bar"><i style={{ width: `${value}%` }} /></div>;

export function QualityPage({ search, change }: { search: QualitySearch; change: (p: QualitySearch) => void }) {
  const w = useWorkshop();
  const allowed = !DEMO_BUILD && (isLead(w.role) || isBilling(w.role));
  const q = useQuery({
    queryKey: ["quality-board", w.user?.id],
    enabled: allowed,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("record_quality");
      if (error) throw error;
      return data as unknown as Board;
    },
  });
  const b = q.data, rows = filterBoard(b?.rows ?? [], search), history = b?.history ?? [], first = history[0], last = history.at(-1);
  return (
    <WorkshopShell>
      <div className="page-heading"><div><h1>Qualité des données</h1><p>Ce qui manque ou doit être corrigé, du plus urgent au moins complet. L’indice informe : il n’autorise jamais une étape bloquée.</p></div></div>
      {!allowed ? <div className="empty-state"><ShieldCheck size={30} /><h2>{DEMO_BUILD ? "Indisponible en démonstration" : "Réservé aux responsables et au service administratif"}</h2></div>
        : q.isError ? <div className="empty-state"><h2>Le tableau n’a pas pu être chargé</h2><button className="button secondary" onClick={() => void q.refetch()}>Réessayer</button></div>
        : !b ? <p className="empty-small">Chargement…</p> : (
        <>
          <div className="qd-tiles">
            <button type="button" className={search.objet || search.regle ? "" : "selected"} onClick={() => change({ objet: undefined, regle: undefined })}><span>Ensemble</span><b className="qd-score">{pct(b.score)}</b><Bar value={b.score ?? 0} /><span>{b.exceptions} exception{b.exceptions > 1 ? "s" : ""} en cours</span></button>
            {(["client", "vehicule", "dossier"] as const).map((k) => {
              const e = b.entities?.[k];
              return <button type="button" key={k} className={search.objet === k ? "selected" : ""} onClick={() => change({ objet: search.objet === k ? undefined : k, regle: undefined })}><span>{{ client: "Clients", vehicule: "Véhicules", dossier: "Dossiers ouverts" }[k]}</span><b className="qd-score">{pct(e?.score)}</b><Bar value={e?.score ?? 0} /><span>{e ? `${e.complete} sur ${e.total} sans rien à compléter` : "Aucune fiche"}</span></button>;
            })}
          </div>
          <div className="qd-cols">
            <div>
              <section className="section-card">
                <h2>À corriger</h2>
                {b.rules.filter((r) => !search.objet || r.entity === search.objet).map((r) => (
                  <button type="button" key={`${r.entity}${r.code}`} className={`qd-rule${search.regle === r.code ? " selected" : ""}`} onClick={() => change({ regle: search.regle === r.code ? undefined : r.code })}><span>{r.label}<br /><small>{r.gate ? `Exigé : ${gateLabels[r.gate]!.toLowerCase()}` : "Conseillé"}</small></span><b>{r.count}</b></button>
                ))}
                {!b.rules.length && <p className="empty-small">Rien à corriger.</p>}
              </section>
              <section className="section-card">
                <h2>Par critère</h2>
                <ul className="qd-list">{Object.entries(b.dimensions ?? {}).map(([k, v]) => <li key={k}><div>{dimensionLabels[k] ?? k}</div><b>{pct(v)}</b></li>)}</ul>
                <h2>Évolution</h2>
                {history.length > 1 && first && last ? (
                  <>
                    <svg viewBox="0 0 300 70" role="img" aria-label={`Indice passé de ${first.score} % à ${last.score} %`} style={{ width: "100%" }}><polyline fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinejoin="round" points={history.map((h, i) => `${4 + (i * 292) / (history.length - 1)},${66 - h.score * 0.62}`).join(" ")} /></svg>
                    <p className="qd-hint">{first.score} % le {new Date(first.day).toLocaleDateString("fr-FR")} → {last.score} % le {new Date(last.day).toLocaleDateString("fr-FR")}</p>
                  </>
                ) : <p className="qd-hint">Un relevé est gardé chaque jour où cette page est ouverte. La courbe apparaît au deuxième.</p>}
              </section>
            </div>
            <section className="section-card">
              <div className="section-heading"><h2>File de travail</h2><span className="count-chip">{rows.length}</span></div>
              <input className="quote-search" aria-label="Filtrer par plaque ou par nom" placeholder="Plaque ou nom…" value={search.q ?? ""} onChange={(e) => change({ q: e.target.value || undefined })} />
              <ul className="qd-list">{rows.slice(0, 100).map((r) => <Row key={`${r.entity}${r.id}`} r={r} rule={search.regle} />)}</ul>
              {!rows.length && <p className="empty-small">Aucune fiche à compléter pour ce filtre.</p>}
              {rows.length > 100 && <p className="qd-hint">100 premières lignes affichées : affinez avec un filtre.</p>}
            </section>
          </div>
        </>
      )}
    </WorkshopShell>
  );
}
function Row({ r, rule }: { r: BoardRow; rule?: string | undefined }) {
  const issues = [...r.issues].sort((a, b) => Number(b.code === rule) - Number(a.code === rule));
  const champ = fields[issues[0]!.code];
  return (
    <li>
      <span className="qd-badge">{r.score} %</span>
      <div><b>{r.label}</b><p>{entityLabels[r.entity as Entity]} · {issues.slice(0, 4).map((i) => i.label).join(", ")}{issues.length > 4 ? ` et ${issues.length - 4} autres` : ""}</p></div>
      {r.entity === "client" ? <Link className="button secondary small" to="/clients" search={{ id: r.id, champ }}>Compléter</Link>
        : r.entity === "vehicule" ? <Link className="button secondary small" to="/vehicules" search={{ id: r.id, champ }}>Compléter</Link>
        : <Link className="button secondary small" to="/dossiers/$id" params={{ id: r.id }}>Ouvrir le dossier</Link>}
    </li>
  );
}
const fields: Record<string, string> = {
  "client.nom": "last_name", "client.prenom": "first_name", "client.telephone": "phone", "client.email": "email", "client.pays": "country", "client.societe": "company", "client.siret": "siret", "client.tva": "vat_number", "client.adresse": "address",
  "vehicule.immatriculation": "plate", "vehicule.marque": "brand", "vehicule.modele": "model", "vehicule.vin": "vin", "vehicule.vin_doublon": "vin", "vehicule.mise_en_circulation": "first_registration", "vehicule.energie": "energy", "vehicule.couleur": "color",
};
