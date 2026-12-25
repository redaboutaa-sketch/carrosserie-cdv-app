import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { CasePage } from "@/components/dossier/case-page";
import { caseTabs, type CaseTab } from "@/lib/journey";

export const Route = createFileRoute("/dossiers/$id")({
  validateSearch: z.object({
    onglet: z.enum(caseTabs.map(([k]) => k) as [CaseTab, ...CaseTab[]]).optional().catch(undefined),
    fiche: z.uuid().optional().catch(undefined),
  }),
  head: () => ({
    meta: [
      { title: "Dossier véhicule · Carrosserie de Vendeville" },
      { name: "description", content: "Avancement, prochaine action et toutes les rubriques d’un véhicule." },
    ],
  }),
  component: Page,
});

function Page() {
  return <CasePage id={Route.useParams().id} search={Route.useSearch()} />;
}
