import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { RegistryPage } from "@/components/registry-pages";
export const Route = createFileRoute("/clients")({
  validateSearch: z.object({
    q: z.string().optional(),
    kind: z.string().optional(),
    id: z.string().optional(),
    page: z.number().optional(),
    champ: z.string().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Clients · Carrosserie de Vendeville" },
      {
        name: "description",
        content: "Coordonnées, véhicules et historique des clients de l’atelier.",
      },
      { property: "og:title", content: "Répertoire clients · Carrosserie de Vendeville" },
      { property: "og:description", content: "Les fiches clients et leurs dossiers réunis." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Clients,
});
function Clients() {
  const search = Route.useSearch(),
    navigate = Route.useNavigate();
  return (
    <RegistryPage
      mode="clients"
      search={search}
      change={(p) => {
        void navigate({ to: ".", search: (prev) => ({ ...prev, ...p }) });
      }}
    />
  );
}
