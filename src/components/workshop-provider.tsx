import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { leaveApp, supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "@supabase/supabase-js";
import { toast } from "sonner";
import {
  demoAction,
  makeDemo,
  defaultPlanning,
  taskCategories,
  toCase,
  toTask,
  type WorkshopData,
  type Role,
} from "@/lib/workshop";

const empty: WorkshopData = {
  cases: [],
  tasks: [],
  notifications: [],
  events: [],
  sms: [],
  people: [],
  absences: [],
  planning: defaultPlanning,
  categories: [...taskCategories],
  earlyCategories: ["Diagnostic", "Démontage"],
};
const TASK_COLUMNS = "*,quote_hold,task_members(person_id,timer_started_at),task_dependencies!task_dependencies_task_id_fkey(depends_on)";
const CASE_COLUMNS = "*,quote_state,case_members(person_id),case_authorizations(*)";
const NOTICE_COLUMNS = "*,notification_reads(read_at)";
/** Lecture propre à chacun : `read_at` de la notification n’était jamais renseigné. */
export const toNotice = ({ notification_reads, ...n }: Record<string, unknown>) =>
  ({ ...n, read_at: n["read_at"] ?? (notification_reads as { read_at: string }[] | undefined)?.[0]?.read_at ?? null }) as unknown as WorkshopData["notifications"][number];
type Saved = { error: { message: string } | null };
type Context = {
  data: WorkshopData;
  user: User | null;
  role: Role | null;
  loading: boolean;
  authLoading: boolean;
  roleLoading: boolean;
  roleError: boolean;
  retryRole: () => void;
  action: (action: string, id: string | null, p: Record<string, string>) => Promise<void>;
  /** Écriture par une fonction contrôlée de la base ; `demo` en est l’équivalent local. Lève une erreur en cas de refus. */
  run: (live: () => PromiseLike<Saved | void>, demo: ((d: WorkshopData, now: string) => WorkshopData) | null, success: string) => Promise<void>;
  unread: number;
  refresh: () => void;
  busy: boolean;
  selected: string | null;
  openCase: (id: string | null) => void;
  /** Fenêtre d’affectation d’un véhicule, ouverte depuis n’importe quelle liste. */
  assigning: string | null;
  openAssign: (id: string | null) => void;
  selectedTask: string | null;
  openTask: (id: string | null) => void;
  logout: () => Promise<void>;
};
const WorkshopContext = createContext<Context | null>(null);

export function WorkshopProvider({ children }: { children: ReactNode }) {
  const [demoData, setDemoData] = useState<WorkshopData>(() => (DEMO_BUILD ? makeDemo() : empty));
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const signingOut = useRef(false);
  // Le dossier ouvert est celui de l’adresse de la page : un lien, un retour ou un rechargement ramènent au même endroit.
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const selected = /^\/dossiers\/([^/]+)/.exec(pathname)?.[1] ?? null;
  const openCase = useCallback((id: string | null) => {
    if (id) void navigate({ to: "/dossiers/$id", params: { id }, search: {} });
  }, [navigate]);
  const [selectedTask, openTask] = useState<string | null>(null);
  const [assigning, openAssign] = useState<string | null>(null);
  const qc = useQueryClient();

  useEffect(() => {
    let alive = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!alive || !["INITIAL_SESSION", "SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) return;
      setUser(session?.user ?? null);
      setAuthLoading(false);
      if (event === "SIGNED_OUT") {
        // Session expirée, révoquée ou fermée dans un autre onglet : aucune donnée métier ne reste affichée.
        qc.clear();
        openTask(null);
        openAssign(null);
        if (!DEMO_BUILD && !signingOut.current) void leaveApp("session");
      }
    });
    supabase.auth.getUser().then(({ data }) => {
      if (!alive) return;
      setUser(data.user);
      setAuthLoading(false);
    });
    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, [qc]);

  const roleQuery = useQuery({
    queryKey: ["role", user?.id],
    enabled: !!user,
    retry: 1,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user!.id)
        .is("disabled_at", null)
        .abortSignal(signal);
      if (error) throw error;
      return data?.[0]?.role ?? null;
    },
  });
  const role = user ? (roleQuery.data ?? null) : null;

  const q = useQuery({
    queryKey: ["atelier", user?.id],
    enabled: !DEMO_BUILD && !!user && !!role,
    queryFn: async ({ signal }): Promise<WorkshopData> => {
      const cases: WorkshopData["cases"] = [];
      const tasks: WorkshopData["tasks"] = [];
      for (let offset = 0; ; offset += 200) {
        const { data, error } = await supabase
          .from("cases")
          .select(CASE_COLUMNS)
          .order("entry_date", { ascending: false })
          .order("id")
          .range(offset, offset + 199)
          .abortSignal(signal);
        if (error) throw error;
        cases.push(...(data ?? []).map(toCase));
        if ((data?.length ?? 0) < 200) break;
      }
      for (let offset = 0; ; offset += 200) {
        const { data, error } = await supabase
          .from("tasks")
          .select(TASK_COLUMNS)
          .order("id")
          .range(offset, offset + 199)
          .abortSignal(signal);
        if (error) throw error;
        tasks.push(...(data ?? []).map(toTask));
        if ((data?.length ?? 0) < 200) break;
      }
      const results = await Promise.all([
        supabase.from("notifications").select(NOTICE_COLUMNS).order("created_at", { ascending: false }).limit(100).abortSignal(signal),
        supabase.from("events").select("*").order("created_at", { ascending: false }).limit(600).abortSignal(signal),
        supabase.from("sms_logs").select("*").order("created_at", { ascending: false }).limit(300).abortSignal(signal),
        supabase.from("profiles").select("id,display_name").limit(100).abortSignal(signal),
        supabase.from("absences").select("id,person_id,kind,start_date,end_date,note").order("start_date").limit(500).abortSignal(signal),
        supabase.rpc("staff_directory").abortSignal(signal),
        supabase.from("task_categories").select("name,before_quote").eq("active", true).order("position").abortSignal(signal),
        supabase.from("staff_skills").select("person_id,skills").abortSignal(signal),
      ]);
      // L’accueil et l’encadrement lisent les horaires ; un technicien garde les horaires par défaut.
      const settings = await supabase
        .from("company_settings")
        .select("opening_start,opening_end,break_start,break_end,workstations")
        .eq("id", 1)
        .abortSignal(signal)
        .maybeSingle();
      if (settings.error) throw settings.error;
      const error = results.find((r) => r.error)?.error;
      if (error) throw error;
      return {
        cases,
        tasks,
        notifications: (results[0].data ?? []).map(toNotice),
        events: results[1].data ?? [],
        sms: results[2].data ?? [],
        people: (results[3].data ?? [])
          .map((p) => {
            const account = results[5].data?.find((a) => a.id === p.id);
            return { ...p, active: !!account, assignable: !!account?.assignable, role: account?.role ?? null, skills: results[7].data?.find((s) => s.person_id === p.id)?.skills ?? [] };
          })
          .sort((a, b) => a.display_name.localeCompare(b.display_name, "fr")),
        categories: (results[6].data ?? []).map((c) => c.name),
        earlyCategories: (results[6].data ?? []).filter((c) => c.before_quote).map((c) => c.name),
        absences: results[4].data ?? [],
        planning: settings.data
          ? {
              opening_start: settings.data.opening_start.slice(0, 5),
              opening_end: settings.data.opening_end.slice(0, 5),
              break_start: settings.data.break_start?.slice(0, 5) ?? null,
              break_end: settings.data.break_end?.slice(0, 5) ?? null,
              workstations: settings.data.workstations,
            }
          : defaultPlanning,
      } as WorkshopData;
    },
  });
  useEffect(() => {
    if (q.error) toast.error("Les dossiers n’ont pas pu être chargés. Réessayez.");
  }, [q.error]);

  const detail = useQuery({
    queryKey: ["atelier", user?.id, "detail", selected],
    enabled: !DEMO_BUILD && !!user && !!role && !!selected && /^[0-9a-f-]{36}$/i.test(selected),
    queryFn: async ({ signal }): Promise<WorkshopData> => {
      const { data: vehicleCase, error } = await supabase
        .from("cases")
        .select(CASE_COLUMNS)
        .eq("id", selected!)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      // Dossier inconnu ou non attribué : la page l’indique, sans erreur.
      if (!vehicleCase) return empty;
      const result: WorkshopData = { ...empty, cases: [toCase(vehicleCase)] };
      for (const table of ["tasks", "events", "sms_logs", "notifications"] as const) {
        const rows: unknown[] = [];
        for (let offset = 0; ; offset += 200) {
          const { data, error } = await supabase
            .from(table)
            .select(table === "tasks" ? TASK_COLUMNS : table === "notifications" ? NOTICE_COLUMNS : "*")
            .eq("case_id", selected!)
            .order("id")
            .range(offset, offset + 199)
            .abortSignal(signal);
          if (error) throw error;
          rows.push(...(data ?? []));
          if ((data?.length ?? 0) < 200) break;
        }
        if (table === "tasks") result.tasks = (rows as Record<string, unknown>[]).map(toTask);
        if (table === "events")
          result.events = (rows as WorkshopData["events"]).sort((a, b) => b.created_at.localeCompare(a.created_at));
        if (table === "sms_logs") result.sms = rows as WorkshopData["sms"];
        if (table === "notifications") result.notifications = (rows as Record<string, unknown>[]).map(toNotice);
      }
      return result;
    },
  });
  useEffect(() => {
    if (detail.error) toast.error("Ce dossier n’a pas pu être chargé.");
  }, [detail.error]);

  // Un appel léger toutes les 45 s : signale les retards, compte les non-lues et ne recharge l’atelier que si quelque chose a changé.
  const pulse = useQuery({
    queryKey: ["pulse", user?.id],
    enabled: !DEMO_BUILD && !!user && !!role,
    refetchInterval: 45_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("workshop_pulse").abortSignal(signal);
      if (error) throw error;
      return data as { unread: number; stamp: string };
    },
  });
  const stamp = pulse.data?.stamp;
  const seen = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (stamp && seen.current && seen.current !== stamp) {
      void qc.invalidateQueries({ queryKey: ["atelier"] });
      void qc.invalidateQueries({ queryKey: ["case-search"] });
    }
    seen.current = stamp;
  }, [stamp, qc]);

  async function reload() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["atelier"] }),
      qc.invalidateQueries({ queryKey: ["case-search"] }),
      qc.invalidateQueries({ queryKey: ["pulse"] }),
    ]);
    void qc.invalidateQueries({ queryKey: ["profit"] });
    void qc.invalidateQueries({ queryKey: ["task-detail"] });
    void qc.invalidateQueries({ queryKey: ["assignment-log"] });
    void qc.invalidateQueries({ queryKey: ["quality-checks"] });
    void qc.invalidateQueries({ queryKey: ["vehicle-history"] });
    void qc.invalidateQueries({ queryKey: ["billing"] });
  }
  const run: Context["run"] = async (live, demo, success) => {
    setBusy(true);
    try {
      if (DEMO_BUILD) {
        if (!demo) throw Error("Disponible dans l’application réelle uniquement");
        const next = demo(demoData, new Date().toISOString());
        setDemoData(next);
      } else {
        const result = await live();
        if (result?.error) throw Error(result.error.message);
        await reload();
      }
      if (success) toast.success(success);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "La modification a échoué");
      throw e;
    } finally {
      setBusy(false);
    }
  };

  const liveData = { ...(q.data ?? empty) };
  if (detail.data) {
    liveData.cases = [...liveData.cases.filter((c) => c.id !== selected), ...detail.data.cases];
    liveData.tasks = [...liveData.tasks.filter((t) => t.case_id !== selected), ...detail.data.tasks];
    liveData.events = [...liveData.events.filter((e) => e.case_id !== selected), ...detail.data.events];
    liveData.sms = [...liveData.sms.filter((e) => e.case_id !== selected), ...detail.data.sms];
    liveData.notifications = [
      ...liveData.notifications.filter((e) => e.case_id !== selected),
      ...detail.data.notifications,
    ];
  }

  async function action(a: string, id: string | null, p: Record<string, string>) {
    setBusy(true);
    try {
      if (DEMO_BUILD) setDemoData((d) => demoAction(d, a, id, p, new Date().toISOString()));
      else {
        const { error } =
          a === "case_edit"
            ? await supabase.rpc("edit_case", { p_id: id!, p_data: p })
            : a === "task_edit"
              ? await supabase.rpc("edit_task", { p_id: id!, p_data: p })
              : a === "task_plan"
                ? await supabase.rpc("plan_task", { p_id: id!, p_data: p })
                : a === "task_timer"
                  ? await supabase.rpc("task_timer", { p_id: id!, p_action: p["action"] ?? "" })
                  : a === "absence_save"
                    ? await supabase.rpc("save_absence", { p_data: p })
                    : a === "absence_delete"
                      ? await supabase.rpc("delete_absence", { p_id: id! })
                      : a === "planning_settings"
                        ? await supabase.rpc("save_planning_settings", { p_data: p })
              : await supabase.rpc("case_action", {
                  p_action: a,
                  ...(id ? { p_id: id } : {}),
                  p_data: p,
                });
        if (error) throw Error(error.message);
        await qc.invalidateQueries({ queryKey: ["atelier"] });
        await qc.invalidateQueries({ queryKey: ["case-search"] });
        void qc.invalidateQueries({ queryKey: ["profit"] });
      }
      toast.success(
        a === "create"
          ? "Dossier créé"
          : a === "quote"
            ? "Dossier mis à jour"
            : a === "return"
              ? "Restitution enregistrée"
              : a === "quality"
                ? "Contrôle qualité conforme"
              : a === "sms_retry"
                ? "SMS simulé enregistré"
                : a === "task_plan"
                  ? p["planned_start"] === ""
                    ? "Intervention retirée du planning"
                    : "Planning mis à jour"
                  : a === "task_timer"
                    ? p["action"] === "pause"
                      ? "Chronomètre en pause"
                      : "Chronomètre relancé"
                    : "Modification enregistrée",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "La modification a échoué");
      throw e;
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkshopContext.Provider
      value={{
        data: DEMO_BUILD ? demoData : liveData,
        user,
        role,
        loading: q.isLoading || detail.isLoading,
        authLoading,
        roleLoading: !!user && roleQuery.isLoading,
        roleError: !!user && roleQuery.isError,
        retryRole: () => void roleQuery.refetch(),
        busy,
        action,
        run,
        unread: DEMO_BUILD ? demoData.notifications.filter((n) => !n.read_at).length : (pulse.data?.unread ?? 0),
        selectedTask,
        openTask,
        assigning,
        openAssign,
        refresh: () => {
          void qc.invalidateQueries({ queryKey: ["atelier"] });
          void qc.invalidateQueries({ queryKey: ["case-search"] });
        },
        selected,
        openCase,
        logout: async () => {
          signingOut.current = true;
          await qc.cancelQueries();
          qc.clear();
          await leaveApp();
        },
      }}
    >
      {children}
    </WorkshopContext.Provider>
  );
}
export function useWorkshop() {
  const value = useContext(WorkshopContext);
  if (!value) throw Error("Atelier indisponible");
  return value;
}
