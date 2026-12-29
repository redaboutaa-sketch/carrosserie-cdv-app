import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { QuotesPage } from "@/components/quotes-page";
export const Route = createFileRoute("/devis")({
  validateSearch: z.object({
    tab: z.string().optional(),
    status: z.string().optional(),
    q: z.string().optional(),
    id: z.string().optional(),
    page: z.number().optional(),
    sign: z.string().optional(),
    new: z.string().optional(),
    invoice: z.string().optional(),
    draft: z.string().optional(),
    assistant: z.string().optional(),
  }),
  head: () => ({
    meta: [
      { title: "Devis · Carrosserie de Vendeville" },
      {
        name: "description",
        content: "Devis, acceptation, envoi au client et factures de l’atelier.",
      },
    ],
  }),
  component: Devis,
});
function Devis() {
  const search = Route.useSearch(),
    navigate = Route.useNavigate();
  return (
    <QuotesPage
      search={search}
      change={(p) => void navigate({ to: ".", search: (prev) => ({ ...prev, ...p }) })}
    />
  );
}
