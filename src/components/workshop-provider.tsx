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
};
type Context = {
  data: WorkshopData;
  demo: boolean;
  user: User | null;
  role: Role | null;
  loading: boolean;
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
  const [demo, setDemo] = useState(true),
    [demoData, setDemoData] = useState(makeDemo),
    [user, setUser] = useState<User | null>(null),
    [role, setRole] = useState<Role | null>(null),
    [busy, setBusy] = useState(false),
    [selected, openCase] = useState<string | null>(null),
    [newOpen, setNewOpen] = useState(false),
    [loginOpen, setLoginOpen] = useState(false);
  const qc = useQueryClient();
  const runTaskStatus = useServerFn(updateTaskStatus);
  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (["INITIAL_SESSION", "SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) {
        setUser(session?.user ?? null);
        if (event === "SIGNED_OUT") {
          qc.removeQueries({ queryKey: ["atelier"] });
          setDemo(true);
          openCase(null);
        }
        if (event === "SIGNED_IN") setDemo(false);
      }
    });
    supabase.auth.getUser().then(({ data }) => setUser(data.user));
    return () => subscription.unsubscribe();
  }, [qc]);
  useEffect(() => {
    if (!user) {
      setRole(null);
      return;
    }
    supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .then(({ data }) => setRole(data?.[0]?.role ?? null));
  }, [user]);
  const q = useQuery({
    queryKey: ["atelier", user?.id],
    enabled: !demo && !!user && !!role,
    queryFn: async (): Promise<WorkshopData> => {
      const results = await Promise.all([
        supabase.from("cases").select("*").order("entry_date", { ascending: false }).limit(300),
        supabase.from("tasks").select("*").limit(1500),
        supabase
          .from("notifications")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(100),
        supabase.from("events").select("*").order("created_at", { ascending: false }).limit(600),
        supabase.from("sms_logs").select("*").order("created_at", { ascending: false }).limit(300),
        supabase.from("profiles").select("id,display_name").limit(100),
      ]);
      const error = results.find((r) => r.error)?.error;
      if (error) throw error;
      return {
        cases: results[0].data ?? [],
        tasks: results[1].data ?? [],
        notifications: results[2].data ?? [],
        events: results[3].data ?? [],
        sms: results[4].data ?? [],
        people: results[5].data ?? [],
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
          result.events = (rows as WorkshopData["events"]).sort((a, b) =>
            b.created_at.localeCompare(a.created_at),
          );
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
    liveData.tasks = [
      ...liveData.tasks.filter((t) => t.case_id !== selected),
      ...detail.data.tasks,
    ];
    liveData.events = [
      ...liveData.events.filter((e) => e.case_id !== selected),
      ...detail.data.events,
    ];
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
          if (result.emailStatus === "sent")
            toast.success(`Intervention enregistrée. ${result.message}`);
          else if (result.message) toast.warning(`Intervention enregistrée. ${result.message}`);
          else toast.success("Modification enregistrée");
          return;
        }
        const { error } =
          a === "case_edit"
            ? await supabase.rpc("edit_case", { p_id: id!, p_data: p })
            : a === "task_edit"
              ? await supabase.rpc("edit_task", { p_id: id!, p_data: p })
              : await supabase.rpc("case_action", {
                  p_action: a,
                  ...(id ? { p_id: id } : {}),
                  p_data: p,
                });
        if (error) throw Error(error.message);
        await qc.invalidateQueries({ queryKey: ["atelier"] });
      }
      toast.success(
        a === "create"
          ? "Dossier créé"
          : a === "quote"
            ? "Validation du devis enregistrée"
            : a === "return"
              ? "Restitution enregistrée"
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
          qc.invalidateQueries({ queryKey: ["atelier"] });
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
  const v = useContext(WorkshopContext);
  if (!v) throw Error("Atelier indisponible");
  return v;
}
