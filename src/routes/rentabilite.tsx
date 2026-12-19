import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ProfitabilityPage } from "@/components/profitability-page";

export const Route = createFileRoute("/rentabilite")({
  validateSearch: z.object({
    tab: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    filter: z.string().optional(),
    q: z.string().optional(),
    page: z.number().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Rentabilité · Carrosserie de Vendeville" },
      { name: "description", content: "Marge directe par véhicule et par salarié, charges fixes, encaissements et tableau de bord financier de l’atelier." },
      { property: "og:title", content: "Rentabilité de l’atelier" },
      { property: "og:description", content: "Chiffre d’affaires facturé, devis acceptés, encaissements et marges, réservés à la direction." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ProfitabilityPage,
});
