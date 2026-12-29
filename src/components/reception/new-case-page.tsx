import { useNavigate } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { DEMO_BUILD } from "@/lib/demo";
import { isBilling, isSupervisor } from "@/lib/roles";
import { useWorkshop } from "@/components/workshop-provider";
import { WorkshopShell } from "@/components/workshop-shell";
import { Intake } from "./intake";

/** Enregistrement administratif : client, véhicule et demande. Le véhicule n’entre pas à l’atelier. */
export function NewCasePage({ plate }: { plate: string }) {
  const w = useWorkshop();
  const navigate = useNavigate();
  const allowed = DEMO_BUILD || isSupervisor(w.role);
  return (
    <WorkshopShell>
      {!allowed ? (
        <div className="empty-state"><ShieldCheck size={38} /><h1>Accès réservé</h1><p>La création d’un dossier est réservée à l’accueil, au chef d’atelier et à l’administration.</p></div>
      ) : (
        <div className="edl rec">
          <div className="page-heading"><div><h1>Nouveau dossier</h1><p>Client, véhicule et demande, pour préparer le devis. Le véhicule sera réceptionné après l’accord du client.</p></div></div>
          <Intake key={plate} initial={plate} openCase={(id) => w.openCase(id)} received={(id) => void navigate({ to: "/dossiers/$id", params: { id }, search: DEMO_BUILD || isBilling(w.role) ? { onglet: "devis" } : {} })} />
        </div>
      )}
    </WorkshopShell>
  );
}
