import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ObjectivesPage } from "@/components/objectives-page";

export const Route = createFileRoute("/objectifs")({
  validateSearch: z.object({ month: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Objectifs · Carrosserie de Vendeville" },
      { name: "description", content: "Objectifs mensuels et annuels de l’atelier : chiffre d’affaires, marge, heures facturées, occupation et véhicules traités." },
      { property: "og:title", content: "Objectifs de l’atelier" },
      { property: "og:description", content: "Suivez la progression de l’atelier par rapport aux objectifs fixés par la direction." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ObjectivesPage,
});
