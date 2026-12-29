import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { NewCasePage } from "@/components/reception/new-case-page";

export const Route = createFileRoute("/dossiers/nouveau")({
  validateSearch: z.object({ plate: z.string().max(20).optional().catch(undefined) }),
  head: () => ({
    meta: [
      { title: "Nouveau dossier · Carrosserie de Vendeville" },
      { name: "description", content: "Enregistrer un client, son véhicule et sa demande, avant le devis." },
    ],
  }),
  component: Page,
});

function Page() {
  return <NewCasePage plate={Route.useSearch().plate ?? ""} />;
}
