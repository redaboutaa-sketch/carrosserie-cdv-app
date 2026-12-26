import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ReceptionPage } from "@/components/reception/reception-page";

export const Route = createFileRoute("/reception")({
  validateSearch: z.object({
    case: z.uuid().optional().catch(undefined),
    plate: z.string().max(20).optional().catch(undefined),
  }),
  head: () => ({
    meta: [
      { title: "Réception · Carrosserie de Vendeville" },
      { name: "description", content: "Réception guidée : véhicule, client, état des lieux signé et transmission à l’atelier." },
    ],
  }),
  component: Page,
});

function Page() {
  return <ReceptionPage search={Route.useSearch()} />;
}
