import { PersonLoad, Skills } from "@/components/pilotage/person-load";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldCheck, Users } from "lucide-react";
import { WorkshopShell } from "@/components/workshop-shell";
import { useWorkshop } from "@/components/workshop-provider";
import { DEMO_BUILD } from "@/lib/demo";
import { isAdmin, isSupervisor } from "@/lib/roles";

export const Route = createFileRoute("/equipe")({
  head: () => ({
    meta: [
      { title: "Équipe · Carrosserie de Vendeville" },
      { name: "description", content: "Les collaborateurs de votre atelier." },
      { property: "og:title", content: "L’équipe de votre atelier" },
      { property: "og:description", content: "Des comptes individuels et des rôles adaptés." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Team,
});

function Team() {
  const w = useWorkshop();
  // Mécaniciens, carrossiers et peintres actifs : ceux qui peuvent recevoir une intervention.
  const people = w.data.people.filter((p) => p.assignable !== false);
  return (
    <WorkshopShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow">UN ATELIER, UNE ÉQUIPE</div>
          <h1>Équipe</h1>
          <p>La charge de chaque mécanicien, carrossier et peintre.</p>
        </div>
        <span className="badge active"><Users size={14} />{people.length} en atelier</span>
      </div>
      {!DEMO_BUILD && isAdmin(w.role) && (
        <div className="alert-box" style={{ marginTop: 25 }}>
          <ShieldCheck size={20} />
          <div>
            <b>Comptes, rôles et invitations</b>
            <p><Link to="/utilisateurs" className="text-button">Gérer les utilisateurs</Link></p>
          </div>
        </div>
      )}
      <div className="people-grid">
        {people.map((p) => (
          <section className="person-card" key={p.id}>
            <span className="avatar">{p.display_name.split(" ").map((n) => n[0]).slice(0, 2).join("")}</span>
            <h2>{p.display_name}</h2>
            <Skills list={p.skills} />
            {(DEMO_BUILD || isSupervisor(w.role)) && <PersonLoad id={p.id} />}
          </section>
        ))}
      </div>
      {!people.length && <div className="empty-small">Aucun mécanicien, carrossier ou peintre actif pour le moment.</div>}
    </WorkshopShell>
  );
}
