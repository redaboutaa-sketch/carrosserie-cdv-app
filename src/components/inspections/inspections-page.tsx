import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, FileCheck2, KeyRound, ListChecks, Search } from "lucide-react";
import { toast } from "sonner";
import { DEMO_BUILD } from "@/lib/demo";
import { isAdmin, isSupervisor } from "@/lib/roles";
import { caseLabel, dateTime, type InspectionKind } from "@/lib/inspections";
import { caseStatus, pageOf, type Case, isExpected, NO_RECEPTION, quoteAccepted } from "@/lib/workshop";
import { Plate, StatusBadge } from "@/components/workshop-shared";
import { WorkshopShell } from "@/components/workshop-shell";
import { useWorkshop } from "@/components/workshop-provider";
import { ChecklistSettings } from "./checklist-settings";
import { InspectionEditor } from "./editor";
import { SignedInspection } from "./signed-view";
import {
  errorText,
  startInspection,
  useChecklist,
  useInspection,
  useInspectionList,
  type ListRow,
} from "./use-inspection";

export type InspectionSearch = {
  tab?: InspectionKind | undefined;
  case?: string | undefined;
  fiche?: string | undefined;
};
const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();
const PAGE = 20;

export function InspectionsPage({ search }: { search: InspectionSearch }) {
  return (
    <WorkshopShell>
      <Content search={search} />
    </WorkshopShell>
  );
}

function Content({ search }: { search: InspectionSearch }) {
  const w = useWorkshop();
  if (DEMO_BUILD)
    return (
      <Notice
        title="Indisponible en démonstration"
        text="Les états des lieux nécessitent la base et l’espace de fichiers privé."
      />
    );
  if (!isSupervisor(w.role))
    return (
      <Notice
        title="Accès réservé"
        text="Les états des lieux sont réservés à l’accueil, au chef d’atelier et à l’administration."
      />
    );
  return search.fiche ? <Opened id={search.fiche} search={search} /> : <Listing search={search} />;
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div className="empty-state">
      <ClipboardCheck size={38} />
      <h1>{title}</h1>
      <p>{text}</p>
    </div>
  );
}

function Opened({ id, search }: { id: string; search: InspectionSearch }) {
  const navigate = useNavigate();
  return (
    <OpenedInspection
      id={id}
      close={(kind) =>
        void navigate({ to: "/etats-des-lieux", search: { tab: kind ?? search.tab } })
      }
      open={(fiche, tab) => void navigate({ to: "/etats-des-lieux", search: { tab, fiche } })}
    />
  );
}

/** Fiche en cours ou signée, utilisable depuis la liste comme depuis la réception d’un véhicule. */
export function OpenedInspection({
  id,
  close: leave,
  open,
}: {
  id: string;
  close: (kind?: InspectionKind) => void;
  open: (fiche: string, kind: InspectionKind) => void;
}) {
  const qc = useQueryClient();
  const q = useInspection(id);
  const close = () => {
    void qc.invalidateQueries({ queryKey: ["inspections"] });
    leave(q.data?.inspection.kind);
  };
  if (q.data) {
    return q.data.inspection.status === "brouillon" ? (
      <InspectionEditor key={id} bundle={q.data} close={close} />
    ) : (
      <SignedInspection
        key={id}
        bundle={q.data}
        close={close}
        open={(fiche) => {
          void qc.invalidateQueries({ queryKey: ["inspections"] });
          open(fiche, q.data.inspection.kind);
        }}
      />
    );
  }
  if (q.isError)
    return (
      <div className="empty-state">
        <h1>Fiche indisponible</h1>
        <p>{q.error.message}</p>
        <button className="button primary" onClick={() => void q.refetch()}>
          Réessayer
        </button>{" "}
        <button className="button secondary" onClick={close}>
          Retour à la liste
        </button>
      </div>
    );
  return <p className="empty-small">Chargement de la fiche…</p>;
}

type Row = {
  vehicle: Case;
  draft: ListRow | undefined;
  signed: ListRow | undefined;
  reception: ListRow | undefined;
};

function Listing({ search }: { search: InspectionSearch }) {
  const w = useWorkshop();
  const navigate = useNavigate();
  const kind = search.tab ?? "reception";
  const list = useInspectionList(true);
  const checklist = useChecklist();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"todo" | "signed">("todo");
  const [page, setPage] = useState(1);
  const [starting, setStarting] = useState("");
  const [settings, setSettings] = useState(false);
  const inspections = list.data ?? [];
  const rows: Row[] = w.data.cases
    .map((vehicle) => {
      const own = inspections.filter((i) => i.case_id === vehicle.id);
      const of = (k: InspectionKind, status: string) =>
        own.find((i) => i.kind === k && i.status === status);
      return {
        vehicle,
        draft: of(kind, "brouillon"),
        signed: of(kind, "signe"),
        reception: of("reception", "signe"),
      };
    })
    .filter(({ vehicle }) => !search.case || vehicle.id === search.case);
  // À faire : brouillons et corrections en cours, puis véhicules présents sans fiche signée.
  // Une réception ne se commence que sur un devis accepté ; un véhicule jamais entré n’a rien à restituer.
  const blocked = (c: Case) => kind === "reception" && isExpected(c) && !quoteAccepted(c);
  const isTodo = (r: Row) => !!r.draft || (!r.signed && !r.vehicle.returned_at && !r.vehicle.closed_at && (kind === "reception" ? !blocked(r.vehicle) : !isExpected(r.vehicle)));
  const words = query.split(/\s+/).map(plain).filter(Boolean);
  const matching = rows.filter(({ vehicle: c }) => {
    const hay = plain(
      `${c.plate}${c.client_name}${c.brand}${c.model}${c.number ? caseLabel(c.number) : ""}`,
    );
    return words.every((x) => hay.includes(x));
  });
  const shown = matching
    .filter((r) => (search.case ? true : filter === "todo" ? isTodo(r) : !!r.signed))
    .sort(
      (a, b) =>
        Number(!!b.draft) - Number(!!a.draft) ||
        (kind === "restitution" && filter === "todo"
          ? Number(!!b.reception) - Number(!!a.reception)
          : 0) ||
        b.vehicle.entry_date.localeCompare(a.vehicle.entry_date),
    );
  const { rows: visible, total } = pageOf(shown, page, PAGE);
  const go = (next: InspectionSearch) => void navigate({ to: "/etats-des-lieux", search: next });
  const switchTo = (tab: InspectionKind) => {
    setPage(1);
    setFilter("todo");
    go({ tab, case: search.case });
  };
  async function start(caseId: string) {
    setStarting(caseId);
    try {
      go({ tab: kind, fiche: await startInspection(caseId, kind) });
    } catch (e) {
      toast.error(errorText(e, "La fiche n’a pas pu être créée"));
      setStarting("");
    }
  }
  return (
    <div className="edl">
      <div className="page-heading">
        <div>
          <h1>États des lieux</h1>
          <p>Réception et restitution des véhicules, avec photos, signatures et PDF archivé.</p>
        </div>
        <div className="edl-row">
          {isAdmin(w.role) && (
            <button
              type="button"
              className="button secondary"
              disabled={!checklist.data}
              onClick={() => setSettings(true)}
            >
              <ListChecks size={18} /> Checklist
            </button>
          )}
          <Link className="button primary" to="/reception">
            <KeyRound size={18} /> Réceptions à faire
          </Link>
        </div>
      </div>
      <div className="edl-tabs" role="tablist">
        {(
          [
            ["reception", "Réception du véhicule"],
            ["restitution", "Restitution du véhicule"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            className={kind === k ? "active" : ""}
            onClick={() => switchTo(k)}
          >
            {l}
          </button>
        ))}
      </div>
      <section className="vehicles-panel edl-panel">
        <div className="edl-row between">
          {search.case ? (
            <button type="button" className="button secondary" onClick={() => go({ tab: kind })}>
              Voir tous les véhicules
            </button>
          ) : (
            <div className="edl-choice small" role="radiogroup" aria-label="Filtrer">
              {(
                [
                  ["todo", "À faire"],
                  ["signed", "Signés"],
                ] as const
              ).map(([v, l]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={filter === v}
                  className={filter === v ? "on" : ""}
                  onClick={() => {
                    setFilter(v);
                    setPage(1);
                  }}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
          <label className="search-box">
            <Search size={18} />
            <input
              aria-label="Rechercher"
              placeholder="Immatriculation, client, dossier"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </label>
        </div>
        {w.loading || list.isLoading ? (
          <p className="empty-small">Chargement…</p>
        ) : list.isError ? (
          <p className="empty-small">
            Les fiches n’ont pas pu être chargées.{" "}
            <button className="button secondary" onClick={() => void list.refetch()}>
              Réessayer
            </button>
          </p>
        ) : !visible.length ? (
          <p className="empty-small">
            {query
              ? "Aucun véhicule ne correspond."
              : filter === "todo"
                ? "Aucun véhicule en attente."
                : "Aucune fiche signée."}
          </p>
        ) : (
          <ul className="edl-list">
            {visible.map(({ vehicle: c, draft, signed, reception }) => {
              const missing = kind === "restitution" && !reception;
              return (
                <li key={c.id}>
                  <div>
                    <Plate value={c.plate} />
                  </div>
                  <div>
                    <b>
                      {c.brand} {c.model}
                    </b>
                    <span>
                      {c.client_name}
                      {c.number ? ` · ${caseLabel(c.number)}` : ""}
                    </span>
                  </div>
                  <div className="edl-state">
                    <StatusBadge status={caseStatus(c, w.data.tasks)} />
                    {draft ? (
                      <span className="badge warning">
                        {draft.version > 1 ? `Correction v${draft.version}` : "Brouillon"} ·{" "}
                        {dateTime(draft.updated_at)}
                      </span>
                    ) : signed ? (
                      <span className="badge success">
                        Signé le {dateTime(signed.signed_at ?? "")}
                      </span>
                    ) : missing ? (
                      <span className="badge neutral">Réception non signée</span>
                    ) : null}
                  </div>
                  <div className="edl-row">
                    {signed && (
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => go({ tab: kind, fiche: signed.id })}
                      >
                        <FileCheck2 size={18} /> Ouvrir
                      </button>
                    )}
                    {blocked(c) && <span className="badge warning">Devis non accepté</span>}
                    {draft && (
                      <button
                        type="button"
                        className="button primary"
                        disabled={blocked(c)}
                        title={blocked(c) ? NO_RECEPTION : undefined}
                        onClick={() => go({ tab: kind, fiche: draft.id })}
                      >
                        Reprendre
                      </button>
                    )}
                    {!draft &&
                      !signed &&
                      !blocked(c) &&
                      !(kind === "reception" && c.returned_at) &&
                      (missing ? (
                        <button
                          type="button"
                          className="button secondary"
                          onClick={() => switchTo("reception")}
                        >
                          Voir la réception
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="button primary"
                          disabled={!!starting}
                          onClick={() => void start(c.id)}
                        >
                          <ClipboardCheck size={18} />{" "}
                          {starting === c.id ? "Ouverture…" : "Commencer"}
                        </button>
                      ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {total > PAGE && (
          <div className="list-pager">
            <span>{total} véhicules</span>
            <div>
              <button
                className="button secondary"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                Précédent
              </button>
              <span>
                {page} / {Math.ceil(total / PAGE)}
              </span>
              <button
                className="button secondary"
                disabled={page * PAGE >= total}
                onClick={() => setPage(page + 1)}
              >
                Suivant
              </button>
            </div>
          </div>
        )}
      </section>
      {settings && checklist.data && (
        <ChecklistSettings items={checklist.data} close={() => setSettings(false)} />
      )}
    </div>
  );
}
