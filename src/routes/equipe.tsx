import { createFileRoute, redirect } from "@tanstack/react-router";

/** Ancienne page « Équipe » : charge et spécialités sont dans « Atelier et planning ». */
export const Route = createFileRoute("/equipe")({
  beforeLoad: () => {
    throw redirect({ to: "/atelier", search: { vue: "collaborateurs", affichage: "charge" } });
  },
});
