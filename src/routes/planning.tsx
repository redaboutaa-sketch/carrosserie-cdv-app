import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PlanningPage } from "@/components/planning-page";

export const Route = createFileRoute("/planning")({
  validateSearch: z.object({
    view: z.string().optional(),
    date: z.string().optional(),
    group: z.string().optional(),
    person: z.string().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Planning · Carrosserie de Vendeville" },
      { name: "description", content: "Planning de l’atelier par jour, semaine et mois : salariés, postes, congés et conflits." },
      { property: "og:title", content: "Planning de l’atelier" },
      { property: "og:description", content: "Organisez les interventions par salarié et par poste de travail." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PlanningPage,
});
