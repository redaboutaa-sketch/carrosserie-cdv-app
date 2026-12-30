import { isSupervisor } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { createContext, useContext, useState, type ReactNode } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useWorkshop } from "./workshop-provider";
import {
  makeRegistry,
  canLinkCase,
  saveDemoCustomer,
  saveDemoVehicle,
  customerSchema,
  vehicleSchema,
  type Registry,
  type CustomerForm,
  type VehicleForm,
  type Customer,
  type Vehicle,
} from "@/lib/registry";
/** La base refuse d’écraser une fiche modifiée entre-temps par quelqu’un d’autre. */
const seen = (rows: { id: string; updated_at?: string }[] | undefined, id: string | undefined) => {
  const at = rows?.find((r) => r.id === id)?.updated_at;
  return at ? { seen_at: at } : {};
};
const RegistryContext = createContext<null | {
  data: Registry;
  loading: boolean;
  error: boolean;
  retry: () => void;
  busy: boolean;
  saveCustomer: (p: CustomerForm, id?: string) => Promise<string>;
  saveVehicle: (p: VehicleForm, id?: string) => Promise<string>;
  linkCase: (caseId: string, vehicleId: string) => Promise<void>;
  createCase: (vehicleId: string, p: Record<string, string>) => Promise<string | null>;
}>(null);
export function RegistryProvider({ children }: { children: ReactNode }) {
  const w = useWorkshop(),
    qc = useQueryClient();
  const [demo, setDemo] = useState<Registry>(() => (DEMO_BUILD ? makeRegistry(w.data.cases) : { customers: [], vehicles: [] }));
  const allowed = DEMO_BUILD || isSupervisor(w.role);
  const q = useQuery({
    queryKey: ["registry", w.user?.id],
    enabled: !DEMO_BUILD && !!w.user && allowed,
    queryFn: async ({ signal }): Promise<Registry> => {
      const customers: Customer[] = [],
        vehicles: Vehicle[] = [];
      for (let offset = 0; ; offset += 200) {
        const { data, error } = await supabase
          .from("customers")
          .select("*")
          .is("merged_into", null)
          .order("id")
          .range(offset, offset + 199)
          .abortSignal(signal);
        if (error) throw error;
        customers.push(...((data ?? []) as unknown as Customer[]));
        if ((data?.length ?? 0) < 200) break;
      }
      for (let offset = 0; ; offset += 200) {
        const { data, error } = await supabase
          .from("vehicles")
          .select("*")
          .order("id")
          .range(offset, offset + 199)
          .abortSignal(signal);
        if (error) throw error;
        vehicles.push(...((data ?? []) as unknown as Vehicle[]));
        if ((data?.length ?? 0) < 200) break;
      }
      return { customers, vehicles };
    },
  });
  const mutation = useMutation({
    mutationFn: async (a: {
      kind: "customer" | "vehicle" | "link" | "create";
      id?: string;
      data: Record<string, unknown>;
    }) => {
      if (a.kind === "customer") {
        const p = customerSchema.parse(a.data);
        if (DEMO_BUILD) {
          const id = a.id ?? `customer-${crypto.randomUUID()}`;
          setDemo((d) => saveDemoCustomer(d, p, id));
          return id;
        }
        const { data, error } = await supabase.rpc("save_customer", {
          p_data: { ...p, ...seen(q.data?.customers, a.id) } as never,
          ...(a.id ? { p_id: a.id } : {}),
        });
        if (error) throw error;
        return data;
      }
      if (a.kind === "vehicle") {
        const p = vehicleSchema.parse(a.data);
        if (DEMO_BUILD) {
          const id = a.id ?? `vehicle-${crypto.randomUUID()}`;
          const next = saveDemoVehicle(demo, p, id);
          setDemo(next);
          return id;
        }
        const { data, error } = await supabase.rpc("save_vehicle", {
          p_data: { ...p, ...seen(q.data?.vehicles, a.id) } as never,
          ...(a.id ? { p_id: a.id } : {}),
        });
        if (error) throw error;
        return data;
      }
      if (a.kind === "link") {
        if (DEMO_BUILD) {
          const c = w.data.cases.find((c) => c.id === a.id),
            v = demo.vehicles.find((v) => v.id === a.data["vehicle_id"]);
          if (!c || !v || !canLinkCase(c, v))
            throw Error(
              "Les immatriculations ne correspondent pas ou le dossier est déjà rattaché",
            );
          await w.action("link_vehicle", a.id ?? null, a.data as Record<string, string>);
          return null;
        }
        const { error } = await supabase.rpc("link_case_vehicle", {
          p_case: a.id!,
          p_vehicle: a.data["vehicle_id"] as string,
        });
        if (error) throw error;
        return null;
      }
      if (DEMO_BUILD) {
        const v = demo.vehicles.find((v) => v.id === a.id),
          c = demo.customers.find((c) => c.id === v?.customer_id);
        if (!v || !c) throw Error("Fiche introuvable");
        await w.action("create", null, {
          ...(a.data as Record<string, string>),
          vehicle_id: v.id,
          plate: v.plate,
          brand: v.brand,
          model: v.model,
          mileage: String(v.mileage),
          client_name: c.name,
          phone: c.phone,
        });
        return null;
      }
      const { data, error } = await supabase.rpc("create_vehicle_case", {
        p_vehicle: a.id!,
        p_data: a.data as never,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["registry"] }),
        qc.invalidateQueries({ queryKey: ["vehicle-history"] }),
        qc.invalidateQueries({ queryKey: ["atelier"] }),
      ]);
      toast.success("Enregistrement effectué");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : ((e as { message?: string } | null)?.message ?? "L’enregistrement a échoué")),
  });
  return (
    <RegistryContext.Provider
      value={{
        data: DEMO_BUILD ? demo : (q.data ?? { customers: [], vehicles: [] }),
        loading: !DEMO_BUILD && q.isLoading,
        error: !DEMO_BUILD && q.isError,
        retry: () => {
          void q.refetch();
        },
        busy: mutation.isPending,
        saveCustomer: (p, id) =>
          mutation
            .mutateAsync({ kind: "customer", data: p, ...(id ? { id } : {}) })
            .then((id) => id!),
        saveVehicle: (p, id) =>
          mutation
            .mutateAsync({
              kind: "vehicle",
              data: p,
              ...(id ? { id } : {}),
            })
            .then((id) => id!),
        linkCase: async (id, vehicleId) => {
          await mutation.mutateAsync({ kind: "link", id, data: { vehicle_id: vehicleId } });
        },
        createCase: (id, data) => mutation.mutateAsync({ kind: "create", id, data }),
      }}
    >
      {children}
    </RegistryContext.Provider>
  );
}
export function useRegistry() {
  const value = useContext(RegistryContext);
  if (!value) throw Error("Répertoire indisponible");
  return value;
}
