import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { DEMO_BUILD } from "@/lib/demo";
import { isTechnician } from "@/lib/roles";
import { useWorkshop } from "@/components/workshop-provider";
import { HomePage } from "@/components/home-page";
import { TechnicianWorkspace } from "@/components/technician-workspace";

export const Route = createFileRoute("/")({
  validateSearch: z.object({
    q: z.string().optional(), status: z.string().optional(), category: z.string().optional(),
    technician: z.string().optional(), date: z.string().optional(), page: z.number().optional(),
  }),
  // Les anciens liens filtrés de l’accueil mènent à la liste des dossiers.
  beforeLoad: ({ search }) => {
    if (Object.values(search).some((v) => v !== undefined)) throw redirect({ to: "/dossiers", search });
  },
  head: () => ({
    meta: [
      { title: "Accueil · Carrosserie de Vendeville" },
      { name: "description", content: "Ce qui vous attend aujourd’hui à l’atelier." },
      { property: "og:title", content: "Votre atelier · Carrosserie de Vendeville" },
      { property: "og:description", content: "Tous les véhicules et les interventions, en un coup d’œil." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Entry,
});

function Entry() {
  const w = useWorkshop();
  return !DEMO_BUILD && isTechnician(w.role) ? <TechnicianWorkspace /> : <HomePage />;
}
