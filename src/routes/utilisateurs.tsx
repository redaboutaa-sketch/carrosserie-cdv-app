import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { UsersPage } from "@/components/users-page";
import { DEMO_BUILD } from "@/lib/demo";
import { isAdmin } from "@/lib/roles";

const text = z.string().max(100).optional().catch(undefined);

export const Route = createFileRoute("/utilisateurs")({
  validateSearch: z.object({ q: text, role: text, statut: text }),
  // Contrôle côté serveur au premier rendu ; les données restent protégées par la base dans tous les cas.
  beforeLoad: ({ context }) => {
    if (!DEMO_BUILD && !isAdmin(context.role)) throw redirect({ to: "/" });
  },
  head: () => ({
    meta: [
      { title: "Utilisateurs · Carrosserie de Vendeville" },
      { name: "description", content: "Comptes, rôles et invitations de votre équipe." },
    ],
  }),
  component: UsersPage,
});
