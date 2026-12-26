import { createFileRoute } from "@tanstack/react-router";
import { TechnicianWorkspace } from "@/components/technician-workspace";

export const Route = createFileRoute("/mes-interventions")({
  head: () => ({
    meta: [
      { title: "Mes interventions · Carrosserie de Vendeville" },
      { name: "description", content: "Les interventions et les véhicules qui vous sont affectés." },
    ],
  }),
  component: TechnicianWorkspace,
});
