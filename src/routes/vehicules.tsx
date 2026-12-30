import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { RegistryPage } from "@/components/registry-pages";
export const Route = createFileRoute("/vehicules")({
  validateSearch: z.object({
    q: z.string().optional(),
    kind: z.string().optional(),
    id: z.string().optional(),
    page: z.number().optional(),
    champ: z.string().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Véhicules · Carrosserie de Vendeville" },
      {
        name: "description",
        content: "Fiches véhicules, VIN et historique des entrées à l’atelier.",
      },
      { property: "og:title", content: "Répertoire véhicules · Carrosserie de Vendeville" },
      { property: "og:description", content: "Un véhicule, tous ses dossiers de réparation." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Vehicles,
});
function Vehicles() {
  const search = Route.useSearch(),
    navigate = Route.useNavigate();
  return (
    <RegistryPage
      mode="vehicules"
      search={search}
      change={(p) => {
        void navigate({ to: ".", search: (prev) => ({ ...prev, ...p }) });
      }}
    />
  );
}
