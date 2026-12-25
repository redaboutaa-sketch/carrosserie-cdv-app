import { createFileRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { WorkshopShell } from "@/components/workshop-shell";
import { useWorkshop } from "@/components/workshop-provider";
import { DEMO_BUILD } from "@/lib/demo";
import { isAdmin, isLead, isSupervisor } from "@/lib/roles";
import type { Role } from "@/lib/workshop";

export const Route = createFileRoute("/aide")({
  head: () => ({ meta: [{ title: "Aide · Carrosserie de Vendeville" }, { name: "description", content: "Le guide de l’application, étape par étape." }] }),
  component: Help,
});

type Guide = { id: string; title: string; who: string; can: (role: Role | null) => boolean; steps: ReactNode[]; note?: ReactNode; image: string; size: [number, number]; alt: string };
const everyone = () => true;

/** Captures réelles de l’application, réalisées avec des données fictives (public/aide-images). */
const guides: Guide[] = [
  {
    id: "collaborateur", title: "Créer un collaborateur", who: "Administrateur", can: isAdmin,
    steps: [
      <>Ouvrez <b>Utilisateurs</b>, puis <b>Ajouter un utilisateur</b>.</>,
      <>Saisissez le nom et l’adresse e-mail, puis choisissez le rôle : c’est lui qui fixe les droits.</>,
      <>Cochez les spécialités. Elles placent la personne en tête des listes d’affectation adaptées.</>,
      <>Laissez l’invitation cochée : la personne reçoit un lien pour choisir son mot de passe.</>,
    ],
    note: "Pour changer un rôle ou des spécialités, utilisez « Modifier ». « Désactiver » ferme l’accès immédiatement et conserve l’historique.",
    image: "collaborateur", size: [1280, 800], alt: "Formulaire de création d’un utilisateur avec rôle et spécialités",
  },
  {
    id: "affecter-vehicule", title: "Affecter un véhicule", who: "Chef d’atelier, administrateur", can: isLead,
    steps: [
      <>Dans le tableau de bord, la fiche du véhicule, le planning ou « Par véhicule », appuyez sur <b>Affecter</b>.</>,
      <>Choisissez un technicien en face de chaque intervention : le choix est enregistré aussitôt.</>,
      <>Plus bas, choisissez le responsable du véhicule, l’équipe, la priorité et la date de restitution prévue.</>,
    ],
    note: "La personne affectée est prévenue dans l’application. Les absents sont signalés dans la liste.",
    image: "affecter-vehicule", size: [1280, 800], alt: "Fenêtre d’affectation d’un véhicule avec ses interventions, leur statut et leur progression",
  },
  {
    id: "intervention", title: "Créer et affecter une intervention", who: "Accueil (création), chef d’atelier, administrateur", can: isSupervisor,
    steps: [
      <>Ouvrez le dossier du véhicule. Le devis doit être validé.</>,
      <>Appuyez sur <b>Ajouter une intervention</b>, décrivez le travail et choisissez sa catégorie.</>,
      <>Choisissez le technicien principal et, si besoin, un renfort, puis la durée et la date.</>,
      <>Enregistrez. Un conflit de planning ou une absence est signalé sans bloquer l’enregistrement.</>,
    ],
    note: "L’accueil peut créer une intervention ; l’affectation revient au chef d’atelier ou à l’administrateur.",
    image: "intervention", size: [1280, 800], alt: "Formulaire de création d’une intervention",
  },
  {
    id: "planning", title: "Consulter le planning", who: "Accueil, chef d’atelier, administrateur", can: isSupervisor,
    steps: [
      <>Ouvrez <b>Planning</b> et choisissez le jour, la semaine ou le mois.</>,
      <>Appuyez sur une intervention pour voir son avancement, changer l’heure ou l’équipe.</>,
      <>Les interventions sans date sont dans <b>À planifier</b> : faites-les glisser sur le planning.</>,
    ],
    image: "planning", size: [1280, 800], alt: "Planning de l’atelier par collaborateur",
  },
  {
    id: "travailler", title: "Démarrer et terminer une intervention", who: "Mécanicien, carrossier, peintre", can: everyone,
    steps: [
      <>Après la connexion, <b>Mes interventions</b> s’ouvre directement.</>,
      <>Appuyez sur <b>Démarrer</b> : votre temps est compté.</>,
      <>Utilisez <b>Pause</b> puis <b>Reprendre</b>. Si une pièce manque, signalez un blocage.</>,
      <>Appuyez sur <b>Terminer</b> quand le travail est fini.</>,
    ],
    note: "Terminer la dernière intervention ne prévient pas le client : le véhicule passe d’abord en contrôle qualité.",
    image: "travailler", size: [390, 844], alt: "Mes interventions sur un téléphone",
  },
  {
    id: "controle", title: "Effectuer le contrôle qualité", who: "Chef d’atelier, administrateur", can: isLead,
    steps: [
      <>Ouvrez un véhicule <b>En attente de contrôle qualité</b> depuis le tableau de bord ou le pilotage.</>,
      <>Vérifiez le véhicule. Ajoutez des remarques et des photos si besoin.</>,
      <><b>Conforme</b> : le véhicule devient « Prêt à restituer » et le client reçoit un e-mail, une seule fois.</>,
      <><b>Non conforme</b> : indiquez le motif, puis rouvrez une intervention ou créez une intervention corrective. Le client n’est pas prévenu.</>,
    ],
    image: "controle", size: [1280, 800], alt: "Contrôle qualité dans le dossier d’un véhicule",
  },
  {
    id: "restituer", title: "Restituer un véhicule", who: "Accueil, chef d’atelier, administrateur", can: isSupervisor,
    steps: [
      <>Dans le dossier d’un véhicule prêt, appuyez sur <b>État des lieux de sortie</b>.</>,
      <>Relevez le kilométrage, prenez les photos et complétez la checklist avec le client.</>,
      <>Faites signer le client, puis signez : la restitution est enregistrée et le document est verrouillé.</>,
    ],
    note: "Un administrateur peut autoriser une restitution exceptionnelle sans ces étapes, avec un motif conservé au dossier.",
    image: "restituer", size: [1280, 800], alt: "État des lieux de sortie d’un véhicule",
  },
];

function Help() {
  const w = useWorkshop();
  // Chacun voit d’abord ce qu’il peut faire ; le reste demeure consultable pour comprendre l’organisation.
  const mine = (g: Guide) => DEMO_BUILD || g.can(w.role);
  const list = [...guides.filter(mine), ...guides.filter((g) => !mine(g))];
  return (
    <WorkshopShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow">GUIDE DE L’ÉQUIPE</div>
          <h1>Aide</h1>
          <p>Du premier jour à la restitution : réception, interventions, contrôle qualité, puis restitution signée.</p>
        </div>
      </div>
      <nav className="help-nav" aria-label="Sommaire de l’aide">
        {list.map((g) => <a key={g.id} href={`#${g.id}`}>{g.title}</a>)}
      </nav>
      {list.map((g) => (
        <section key={g.id} id={g.id} className="section-card help-guide">
          <h2>{g.title}</h2>
          <p className="pil-muted">{g.who}</p>
          <ol>{g.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          {g.note && <p className="help-note">{g.note}</p>}
          <figure>
            <img className={g.size[0] < 600 ? "phone" : undefined} src={`/aide-images/${g.image}.webp`} width={g.size[0]} height={g.size[1]} alt={g.alt} loading="lazy" />
            <figcaption>{g.alt}. Données fictives.</figcaption>
          </figure>
        </section>
      ))}
    </WorkshopShell>
  );
}
