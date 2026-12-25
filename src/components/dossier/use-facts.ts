import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { DEMO_BUILD } from "@/lib/demo";
import { demoFacts, type Facts } from "@/lib/journey";
import type { Case } from "@/lib/workshop";
import { useWorkshop } from "@/components/workshop-provider";

/** Faits de chaque dossier, relus avec les données de l’atelier. */
export function useFacts(cases: Case[]) {
  const w = useWorkshop();
  const ids = cases.map((c) => c.id).sort();
  const q = useQuery({
    queryKey: ["atelier", "faits", w.user?.id, ids],
    enabled: !DEMO_BUILD && ids.length > 0 && !!w.role,
    placeholderData: (old) => old,
    queryFn: async () => {
      const all: Record<string, Facts> = {};
      for (let i = 0; i < ids.length; i += 500) {
        const { data, error } = await supabase.rpc("case_facts", { p_cases: ids.slice(i, i + 500) });
        if (error) throw new Error(error.message);
        Object.assign(all, data);
      }
      return all;
    },
  });
  return {
    of: (id: string): Facts | undefined => (DEMO_BUILD ? demoFacts(cases.find((c) => c.id === id)!) : q.data?.[id]),
    loading: !DEMO_BUILD && q.isLoading,
    error: q.isError,
    retry: () => void q.refetch(),
  };
}
