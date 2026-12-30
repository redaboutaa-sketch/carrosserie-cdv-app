import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { QualityPage } from "@/components/quality-page";

export const Route = createFileRoute("/qualite")({
  validateSearch: z.object({ objet: z.string().optional(), regle: z.string().optional(), q: z.string().optional() }),
  head: () => ({ meta: [{ title: "Qualité des données · Carrosserie de Vendeville" }, { name: "description", content: "Informations à compléter dans les fiches et les dossiers de l’atelier." }] }),
  component: Quality,
});
function Quality() {
  const navigate = Route.useNavigate();
  return <QualityPage search={Route.useSearch()} change={(p) => void navigate({ to: ".", search: (prev) => ({ ...prev, ...p }), replace: true })} />;
}
