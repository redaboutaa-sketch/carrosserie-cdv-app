import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";

/** Ancienne adresse du planning : le calendrier est dans « Atelier et planning », par collaborateur. */
export const Route = createFileRoute("/planning")({
  validateSearch: z.object({ view: z.string().optional(), date: z.string().optional(), group: z.string().optional(), person: z.string().optional() }),
  beforeLoad: ({ search: { view, ...rest } }) => {
    throw redirect({ to: "/atelier", search: { vue: "collaborateurs", affichage: "calendrier", periode: view, ...rest } });
  },
});
