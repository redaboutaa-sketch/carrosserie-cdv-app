import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { updateTaskStatus } from "@/lib/ready-email.functions";
import type { User } from "@supabase/supabase-js";
import { toast } from "sonner";
import {
  demoAction,
  makeDemo,
  defaultPlanning,
  type WorkshopData,
  type Role,
  type TaskStatus,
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
};
type Context = {
  data: WorkshopData;
  demo: boolean;
  user: User | null;
  role: Role | null;
  loading: boolean;
  authLoading: boolean;
  roleLoading: boolean;
  roleError: boolean;
  retryRole: () => void;
  action: (action: string, id: string | null, p: Record<string, string>) => Promise<void>;
  enterLive: () => void;
  enterDemo: () => void;
  refresh: () => void;
  busy: boolean;
  selected: string | null;
  openCase: (id: string | null) => void;
  newOpen: boolean;
  setNewOpen: (v: boolean) => void;
  loginOpen: boolean;
  setLoginOpen: (v: boolean) => void;
  logout: () => Promise<void>;
};
const WorkshopContext = createContext<Context | null>(null);

export function WorkshopProvider({ children }: { children: ReactNode }) {
  const [demo, setDemo] = useState(true);
  const [demoData, setDemoData] = useState(makeDemo);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selected, openCase] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const qc = useQueryClient();
  const runTaskStatus = useServerFn(updateTaskStatus);

  useEffect(() => {
    let alive = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!alive || !["INITIAL_SESSION", "SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) return;
      setUser(session?.user ?? null);
      setAuthLoading(false);
      if (event === "SIGNED_OUT") {
        qc.removeQueries({ queryKey: ["atelier"] });
        qc.removeQueries({ queryKey: ["role"] });
        setDemo(true);
        openCase(null);
      }
      if (event === "SIGNED_IN") setDemo(false);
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
        .abortSignal(signal);
      if (error) throw error;
      return data?.[0]?.role ?? null;
    },
  });
  const role = user ? (roleQuery.data ?? null) : null;
  // Un technicien déjà connecté arrive directement sur ses interventions, sans passer par la démonstration.
  useEffect(() => {
    if (role === "technicien") setDemo(false);
  }, [role]);

  const q = useQuery({
    queryKey: ["atelier", user?.id],
    enabled: !demo && !!user && !!role,
    queryFn: async ({ signal }): Promise<WorkshopData> => {
      const cases: WorkshopData["cases"] = [];
      const tasks: WorkshopData["tasks"] = [];
      for (let offset = 0; ; offset += 200) {
        const { data, error } = await supabase
          .from("cases")
          .select("*")
          .order("entry_date", { ascending: false })
          .order("id")
          .range(offset, offset + 199)
          .abortSignal(signal);
        if (error) throw error;
        cases.push(...(data ?? []));
        if ((data?.length ?? 0) < 200) break;
      }
      for (let offset = 0; ; offset += 200) {
        const { data, error } = await supabase
          .from("tasks")
          .select("*")
          .order("id")
          .range(offset, offset + 199)
          .abortSignal(signal);
        if (error) throw error;
        tasks.push(...((data ?? []) as WorkshopData["tasks"]));
        if ((data?.length ?? 0) < 200) break;
      }
      const results = await Promise.all([
        supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(100).abortSignal(signal),
        supabase.from("events").select("*").order("created_at", { ascending: false }).limit(600).abortSignal(signal),
        supabase.from("sms_logs").select("*").order("created_at", { ascending: false }).limit(300).abortSignal(signal),
        supabase.from("profiles").select("id,display_name").limit(100).abortSignal(signal),
        supabase.from("absences").select("id,person_id,kind,start_date,end_date,note").order("start_date").limit(500).abortSignal(signal),
      ]);
      // L’accueil et le responsable lisent les horaires ; un technicien garde les horaires par défaut.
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
        notifications: results[0].data ?? [],
        events: results[1].data ?? [],
        sms: results[2].data ?? [],
        people: results[3].data ?? [],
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
    enabled: !demo && !!user && !!role && !!selected,
    queryFn: async ({ signal }): Promise<WorkshopData> => {
      const { data: vehicleCase, error } = await supabase
        .from("cases")
        .select("*")
        .eq("id", selected!)
        .abortSignal(signal)
        .single();
      if (error) throw error;
      const result: WorkshopData = { ...empty, cases: [vehicleCase] };
      for (const table of ["tasks", "events", "sms_logs", "notifications"] as const) {
        const rows: unknown[] = [];
        for (let offset = 0; ; offset += 200) {
          const { data, error } = await supabase
            .from(table)
            .select("*")
            .eq("case_id", selected!)
            .order("id")
            .range(offset, offset + 199)
            .abortSignal(signal);
          if (error) throw error;
          rows.push(...(data ?? []));
          if ((data?.length ?? 0) < 200) break;
        }
        if (table === "tasks") result.tasks = rows as WorkshopData["tasks"];
        if (table === "events")
          result.events = (rows as WorkshopData["events"]).sort((a, b) => b.created_at.localeCompare(a.created_at));
        if (table === "sms_logs") result.sms = rows as WorkshopData["sms"];
        if (table === "notifications") result.notifications = rows as WorkshopData["notifications"];
      }
      return result;
    },
  });
  useEffect(() => {
    if (detail.error) toast.error("Ce dossier n’a pas pu être chargé.");
  }, [detail.error]);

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
      if (demo) setDemoData((d) => demoAction(d, a, id, p, new Date().toISOString()));
      else {
        if (a === "task_status") {
          const result = await runTaskStatus({
            data: {
              taskId: id!,
              input: {
                status: (p["status"] ?? "À faire") as TaskStatus,
                part: p["part"] ?? "",
                delivery_date: p["delivery_date"] ?? "",
                notes: p["notes"] ?? "",
              },
            },
          });
          await qc.invalidateQueries({ queryKey: ["atelier"] });
          await qc.invalidateQueries({ queryKey: ["case-search"] });
          void qc.invalidateQueries({ queryKey: ["profit"] });
          if (result.emailStatus === "not_ready" || result.emailStatus === "ignored")
            toast.success("Intervention enregistrée");
          else if (result.emailStatus === "sent") toast.success(`Intervention enregistrée. ${result.message}`);
          else if (result.message) toast.warning(`Intervention enregistrée. ${result.message}`);
          else toast.success("Modification enregistrée");
          return;
        }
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
            ? "Devis externe enregistré"
            : a === "return"
              ? "Restitution enregistrée"
              : a === "quality"
                ? "Contrôle qualité validé · restitution possible"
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
        data: demo ? demoData : liveData,
        demo,
        user,
        role,
        loading: q.isLoading || detail.isLoading,
        authLoading,
        roleLoading: !!user && roleQuery.isLoading,
        roleError: !!user && roleQuery.isError,
        retryRole: () => void roleQuery.refetch(),
        busy,
        action,
        enterLive: () => {
          if (!user) {
            setLoginOpen(true);
            return;
          }
          setDemo(false);
          openCase(null);
        },
        enterDemo: () => {
          setDemo(true);
          openCase(null);
        },
        refresh: () => {
          void qc.invalidateQueries({ queryKey: ["atelier"] });
          void qc.invalidateQueries({ queryKey: ["case-search"] });
        },
        selected,
        openCase,
        newOpen,
        setNewOpen,
        loginOpen,
        setLoginOpen,
        logout: async () => {
          await qc.cancelQueries({ queryKey: ["atelier"] });
          qc.removeQueries({ queryKey: ["atelier"] });
          qc.removeQueries({ queryKey: ["role"] });
          await supabase.auth.signOut();
          setDemo(true);
          openCase(null);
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
