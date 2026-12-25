import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { DEMO_BUILD } from "@/lib/demo";
import { isTechnician } from "@/lib/roles";

const views: Record<string, { vue: string; affichage?: string }> = {
  statut: { vue: "liste", affichage: "colonnes" }, equipe: { vue: "collaborateurs", affichage: "charge" }, vehicules: { vue: "vehicules" }, liste: { vue: "liste" }, temps: { vue: "liste" },
};
/** Ancienne adresse du pilotage : les liens et favoris mènent à « Atelier et planning ». */
export const Route = createFileRoute("/interventions")({
  validateSearch: z.object({ technician: z.string().optional(), category: z.string().optional(), view: z.string().optional(), focus: z.string().optional() }),
  beforeLoad: ({ context, search }) => {
    if (!DEMO_BUILD && isTechnician(context.role)) throw redirect({ to: "/mes-interventions" });
    if (search.focus === "prets" || search.focus === "controle") throw redirect({ to: "/livraison" });
    throw redirect({ to: "/atelier", search: { ...views[search.view ?? ""], technician: search.technician, category: search.category, focus: search.focus === "bloquees" ? "arret" : search.focus } });
  },
});
