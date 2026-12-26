import { createFileRoute, redirect } from "@tanstack/react-router";
import { DEMO_BUILD } from "@/lib/demo";
import { isTechnician } from "@/lib/roles";
import { DeliveryPage } from "@/components/delivery-page";

export const Route = createFileRoute("/livraison")({
  beforeLoad: ({ context }) => {
    if (!DEMO_BUILD && isTechnician(context.role)) throw redirect({ to: "/mes-interventions" });
  },
  head: () => ({ meta: [{ title: "Livraison · Carrosserie de Vendeville" }, { name: "description", content: "Véhicules à contrôler, à rendre et dossiers à clôturer." }] }),
  component: DeliveryPage,
});
