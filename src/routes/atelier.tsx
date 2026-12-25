import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { DEMO_BUILD } from "@/lib/demo";
import { isTechnician } from "@/lib/roles";
import { WorkshopBoard } from "@/components/pilotage/board";

const text = z.string().max(60).optional().catch(undefined);
export const Route = createFileRoute("/atelier")({
  validateSearch: z.object({ vue: text, affichage: text, focus: text, technician: text, category: text, periode: text, date: text, group: text, person: text }),
  beforeLoad: ({ context }) => {
    if (!DEMO_BUILD && isTechnician(context.role)) throw redirect({ to: "/mes-interventions" });
  },
  head: () => ({
    meta: [
      { title: "Atelier et planning · Carrosserie de Vendeville" },
      { name: "description", content: "Travaux par véhicule, par collaborateur et liste des interventions : affectation, planning et blocages." },
    ],
  }),
  component: WorkshopBoard,
});
