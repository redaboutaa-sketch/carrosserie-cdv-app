import { createFileRoute } from "@tanstack/react-router";
import { TeamPage } from "@/components/team-page";
export const Route = createFileRoute("/equipe")({
  head: () => ({
    meta: [
      { title: "Équipe · Carrosserie de Vendeville" },
      { name: "description", content: "Les collaborateurs et les droits de votre atelier." },
      { property: "og:title", content: "L’équipe de votre atelier" },
      { property: "og:description", content: "Des comptes individuels et des rôles adaptés." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: TeamPage,
});
