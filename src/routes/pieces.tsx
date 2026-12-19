import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PartsPage } from "@/components/parts-page";

export const Route = createFileRoute("/pieces")({
  validateSearch: z.object({
    tab: z.string().optional(),
    status: z.string().optional(),
    q: z.string().optional(),
    page: z.number().optional(),
    task: z.string().optional(),
    new: z.number().optional(),
    id: z.string().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Pièces et fournisseurs · Carrosserie de Vendeville" },
      { name: "description", content: "Demandes de pièces, commandes fournisseurs, réceptions, stock, retours et avoirs de l’atelier." },
      { property: "og:title", content: "Pièces et fournisseurs de l’atelier" },
      { property: "og:description", content: "Suivez les pièces de la demande du salarié à leur consommation sur le dossier véhicule." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PartsPage,
});
