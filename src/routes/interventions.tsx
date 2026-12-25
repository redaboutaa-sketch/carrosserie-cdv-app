import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { isTechnician } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { useWorkshop } from "@/components/workshop-provider";
import { TechnicianWorkspace } from "@/components/technician-workspace";
import { WorkshopBoard } from "@/components/pilotage/board";

export const Route = createFileRoute("/interventions")({
  validateSearch: z.object({
    technician: z.string().optional(),
    category: z.string().optional(),
    view: z.string().optional(),
    focus: z.string().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Pilotage de l’atelier · Carrosserie de Vendeville" },
      { name: "description", content: "Affectez les interventions, suivez leur avancement et débloquez les réparations." },
      { property: "og:title", content: "Pilotage de votre atelier" },
      { property: "og:description", content: "Interventions, charge de l’équipe et véhicules prêts à restituer." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: InterventionsEntry,
});

function InterventionsEntry() {
  const w = useWorkshop();
  return !DEMO_BUILD && isTechnician(w.role) ? <TechnicianWorkspace /> : <WorkshopBoard />;
}
