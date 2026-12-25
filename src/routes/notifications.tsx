import { isOffice } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { createFileRoute } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { AlertTriangle, Bell, CheckCheck, ArrowRight, ChevronLeft, ChevronRight, FlaskConical, MessageSquare } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { WorkshopShell } from "@/components/workshop-shell";
import { toNotice, useWorkshop } from "@/components/workshop-provider";
import { pageOf, smsStatusLabel, type Notice, type SMS } from "@/lib/workshop";

export const Route = createFileRoute("/notifications")({
  validateSearch: z.object({ page: z.number().optional(), sms: z.number().optional() }),
  head: () => ({
    meta: [
      { title: "Notifications · Carrosserie de Vendeville" },
      { name: "description", content: "Suivez les affectations, les pièces attendues et les restitutions." },
      { property: "og:title", content: "Notifications de votre atelier" },
      { property: "og:description", content: "Toutes les informations utiles à votre équipe." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Notifications,
});

const PAGE_SIZE = 20;

/** Historique paginé : découpé par Lovable Cloud en réel, en mémoire pour la démonstration. */
function useHistory<T extends { id: string }>(table: "notifications" | "sms_logs", demoRows: T[], requested: number, enabled: boolean) {
  const w = useWorkshop();
  const page = Math.max(1, Math.floor(requested));
  const q = useQuery({
    queryKey: ["atelier", w.user?.id, "history", table, page],
    enabled: enabled && !DEMO_BUILD && !!w.user,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const from = (page - 1) * PAGE_SIZE;
      const r = await supabase
        .from(table)
        .select(table === "notifications" ? "*,notification_reads(read_at)" : "*", { count: "exact" })
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, from + PAGE_SIZE - 1)
        .abortSignal(signal);
      if (r.error && r.error.code !== "PGRST103") throw r.error;
      return { rows: (table === "notifications" ? ((r.data ?? []) as unknown as Record<string, unknown>[]).map(toNotice) : (r.data ?? [])) as unknown as T[], total: r.count ?? 0 };
    },
  });
  if (DEMO_BUILD) return { page, ...pageOf(demoRows, page, PAGE_SIZE), loading: false, error: false };
  return { page, rows: q.data?.rows ?? [], total: q.data?.total ?? 0, loading: q.isLoading, error: q.isError };
}

function Pager({ label, page, total, go }: { label: string; page: number; total: number; go: (page: number) => void }) {
  if (total <= PAGE_SIZE) return null;
  return (
    <div className="list-pager">
      <span>
        {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} sur {total}
      </span>
      <div>
        <button className="pagination-button" aria-label={`${label} : page précédente`} disabled={page === 1} onClick={() => go(page - 1)}>
          <ChevronLeft size={15} />
        </button>
        <span className="current-page">{page}</span>
        <button className="pagination-button" aria-label={`${label} : page suivante`} disabled={page * PAGE_SIZE >= total} onClick={() => go(page + 1)}>
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}

function Notifications() {
  const w = useWorkshop();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const office = DEMO_BUILD || isOffice(w.role);
  const notices = useHistory<Notice>("notifications", w.data.notifications, search.page ?? 1, true);
  const sms = useHistory<SMS>("sms_logs", w.data.sms, search.sms ?? 1, office);
  const plate = (caseId: string) => w.data.cases.find((c) => c.id === caseId)?.plate ?? "Dossier";
  const go = (key: "page" | "sms") => (page: number) =>
    void navigate({ to: ".", search: (prev) => ({ ...prev, [key]: page > 1 ? page : undefined }) });
  const read = (ids?: string[]) =>
    w.run(
      () => supabase.rpc("mark_notifications_read", ids ? { p_ids: ids } : {}),
      (d, now) => ({ ...d, notifications: d.notifications.map((n) => (!ids || ids.includes(n.id) ? { ...n, read_at: n.read_at ?? now } : n)) }),
      "",
    ).catch(() => undefined);
  function open(n: Notice) {
    if (!n.read_at) void read([n.id]);
    if (n.task_id && w.data.tasks.some((t) => t.id === n.task_id)) w.openTask(n.task_id);
    else w.openCase(n.case_id);
  }
  return (
    <WorkshopShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow">RIEN NE VOUS ÉCHAPPE</div>
          <h1>Notifications</h1>
          <p>Les nouvelles de l’atelier et les messages de restitution.</p>
        </div>
        <span className="badge active">
          <Bell size={13} />
          {w.unread} non lues
        </span>
      </div>
      <section className="section-card">
        <div className="section-row"><h2>Activité de l’équipe</h2>{w.unread > 0 && <button className="button secondary small" disabled={w.busy} onClick={() => void read()}><CheckCheck size={15} /> Tout marquer comme lu</button>}</div>
        {notices.error && <div className="empty-small">Les notifications n’ont pas pu être chargées.</div>}
        {notices.rows.map((n) => (
          <button className={`notice-row${n.read_at ? "" : " unread"}`} key={n.id} onClick={() => open(n)}>
            <span className={`activity-icon ${["blocage", "retard"].includes(n.kind ?? "") ? "amber" : "green"}`}>
              {["blocage", "retard"].includes(n.kind ?? "") ? <AlertTriangle size={18} /> : <Bell size={18} />}
            </span>
            <div>
              <b>{n.title}</b>
              <p>
                {plate(n.case_id)} · {new Date(n.created_at).toLocaleString("fr-FR")}
              </p>
            </div>
            <ArrowRight size={17} />
          </button>
        ))}
        {!notices.loading && !notices.error && !notices.rows.length && (
          <div className="empty-small">Aucune notification pour le moment.</div>
        )}
        <Pager label="Notifications" page={notices.page} total={notices.total} go={go("page")} />
      </section>
      {office && (
        <section className="section-card">
          <h2>
            <FlaskConical size={16} style={{ display: "inline", marginRight: 8 }} /> Journal des SMS simulés
          </h2>
          <p>Aucun message réel n’est envoyé. La dernière intervention terminée déclenche un seul enregistrement automatique.</p>
          {sms.rows.map((s) => (
            <button className="notice-row" key={s.id} onClick={() => w.openCase(s.case_id)}>
              <span className="activity-icon green">
                <MessageSquare size={18} />
              </span>
              <div>
                <b>
                  {smsStatusLabel(s.status)} · {plate(s.case_id)}
                </b>
                <p>
                  {new Date(s.created_at).toLocaleString("fr-FR")} · {s.automatic ? "Automatique" : "Relance manuelle"}
                </p>
              </div>
              <ArrowRight size={17} />
            </button>
          ))}
          <Pager label="SMS" page={sms.page} total={sms.total} go={go("sms")} />
        </section>
      )}
    </WorkshopShell>
  );
}
