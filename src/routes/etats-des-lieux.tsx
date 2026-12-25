import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { InspectionsPage } from "@/components/inspections/inspections-page";

export const Route = createFileRoute("/etats-des-lieux")({
  validateSearch: z.object({
    tab: z.enum(["reception", "restitution"]).optional().catch(undefined),
    case: z.uuid().optional().catch(undefined),
    fiche: z.uuid().optional().catch(undefined),
  }),
  head: () => ({
    meta: [
      { title: "États des lieux · Carrosserie de Vendeville" },
      {
        name: "description",
        content:
          "Réception et restitution des véhicules : photos, dommages, signatures et documents.",
      },
    ],
  }),
  component: Page,
});

function Page() {
  return <InspectionsPage search={Route.useSearch()} />;
}
