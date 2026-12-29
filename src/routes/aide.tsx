import { createFileRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { WorkshopShell } from "@/components/workshop-shell";
import { useWorkshop } from "@/components/workshop-provider";
import { DEMO_BUILD } from "@/lib/demo";
import { isAdmin, isBilling, isLead, isSupervisor } from "@/lib/roles";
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
    id: "nouveau", title: "Ouvrir un dossier et faire accepter le devis", who: "Accueil (dossier), administratif et administrateur (devis)", can: isSupervisor,
    steps: [
      <>Appuyez sur <b>Nouveau dossier</b> et tapez la plaque ou le nom du client : s’il est connu, ses informations sont reprises. Le véhicule n’entre pas encore à l’atelier.</>,
      <>Si le client doit montrer les dommages, fixez un <b>rendez-vous d’estimation</b>. Ce n’est pas une réception.</>,
      <>Dans l’onglet Devis, préparez puis envoyez le devis. Un devis envoyé ou consulté n’est pas un devis accepté.</>,
      <>À la réponse du client, ouvrez le devis : <b>Enregistrer l’accord du client</b>, avec son nom, la date et le devis signé, l’e-mail ou le courrier.</>,
    ],
    note: "Le devis change après l’accord ? « Préparer une nouvelle version » : le client doit l’accepter à son tour. Sans suite, « Classer le dossier sans suite » le retire des listes sans rien supprimer.",
    image: "nouveau", size: [1280, 800], alt: "Dossier avec devis non accepté et réception impossible",
  },
  {
    id: "recevoir", title: "Réceptionner un véhicule", who: "Accueil, administratif, chef d’atelier, administrateur", can: isSupervisor,
    steps: [
      <>Quand le devis est accepté, choisissez la date dans le dossier : <b>Planifier la réception</b>.</>,
      <>À l’arrivée du véhicule, ouvrez <b>Réception</b> et appuyez sur <b>Réceptionner le véhicule</b>.</>,
      <>Faites l’état des lieux d’entrée avec le client : kilométrage, photos, dommages, clés, signatures. Le véhicule est réceptionné à la signature.</>,
      <>Appuyez sur <b>Transmettre à l’atelier</b>. Le chef d’atelier est prévenu et les travaux peuvent commencer.</>,
    ],
    note: "Tant que le devis n’est pas accepté, le bouton reste grisé pour tout le monde, administrateur compris. Des travaux en plus se découvrent ensuite ? Faites un devis complémentaire : seuls ces travaux attendent l’accord.",
    image: "recevoir", size: [1280, 800], alt: "Réceptions possibles et véhicules dont le devis n’est pas accepté",
  },
  {
    id: "dossier", title: "Suivre un dossier véhicule", who: "Toute l’équipe", can: everyone,
    steps: [
      <>Ouvrez <b>Dossiers véhicules</b> et touchez une plaque.</>,
      <>La barre du haut montre l’étape en cours, le bandeau bleu la <b>prochaine action</b> et la personne attendue.</>,
      <>Appuyez sur ce bouton pour faire l’action : vous n’avez pas à chercher le bon écran.</>,
      <>Les onglets regroupent devis, interventions, pièces, contrôle, factures, livraison et documents.</>,
    ],
    image: "dossier", size: [1280, 800], alt: "Fiche d’un véhicule avec son avancement et sa prochaine action",
  },
  {
    id: "devis", title: "Passer du devis aux interventions", who: "Chef d’atelier, administrateur", can: isLead,
    steps: [
      <>Une fois le devis accepté, le dossier propose les travaux tirés de ses lignes.</>,
      <>Regroupez, renommez ou retirez des travaux, puis ajustez les durées.</>,
      <>Choisissez un technicien, ou laissez <b>À affecter plus tard</b> : l’application n’affecte personne à votre place.</>,
      <>Appuyez sur <b>Créer les interventions</b>.</>,
    ],
    note: "Les interventions peuvent être préparées avant l’arrivée du véhicule ; elles ne commencent qu’après sa réception.",
    image: "devis", size: [1280, 800], alt: "Travaux proposés à partir du devis accepté",
  },
  {
    id: "atelier", title: "Affecter et réaffecter les travaux", who: "Chef d’atelier, administrateur", can: isLead,
    steps: [
      <>Ouvrez <b>Atelier et planning</b>. Trois vues : par véhicule, par collaborateur, liste des interventions.</>,
      <>Les boutons du haut montrent les travaux non affectés, non planifiés, bloqués, sans pièce, en retard ou à contrôler.</>,
      <>Choisissez un technicien dans la liste en face de l’intervention : le choix est enregistré aussitôt.</>,
      <>En cas d’absence, changez simplement le nom. L’ancien et le nouveau technicien sont prévenus.</>,
    ],
    note: "« Colonnes par statut » affiche les mêmes interventions sous forme de cartes à déplacer.",
    image: "atelier", size: [1280, 800], alt: "Atelier et planning, liste des interventions",
  },
  {
    id: "planning", title: "Planifier la semaine", who: "Accueil, administratif, chef d’atelier, administrateur", can: isSupervisor,
    steps: [
      <>Dans <b>Atelier et planning</b>, ouvrez <b>Par collaborateur</b>.</>,
      <>Choisissez le jour, la semaine ou le mois. Touchez une intervention pour changer l’heure ou l’équipe.</>,
      <>Les travaux sans date sont dans <b>À planifier</b> : faites-les glisser sur le calendrier.</>,
      <><b>Charge et disponibilités</b> montre le temps restant, les spécialités et les absences de chacun.</>,
    ],
    image: "planning", size: [1280, 800], alt: "Calendrier de l’atelier par collaborateur",
  },
  {
    id: "pieces", title: "Demander, commander et recevoir une pièce", who: "Technicien (demande), administratif, chef d’atelier", can: everyone,
    steps: [
      <>Dans l’onglet <b>Pièces</b> du dossier, appuyez sur <b>Demander une pièce</b>. Indiquez si elle bloque le travail.</>,
      <>L’administratif ou le chef d’atelier valide, choisit la référence et passe la commande.</>,
      <>La date de livraison prévue s’affiche dans le dossier et chez le technicien.</>,
      <>À la réception, l’intervention bloquée redevient <b>prête à reprendre</b> et le technicien est prévenu.</>,
    ],
    image: "pieces", size: [1280, 800], alt: "Demande de pièce dans le dossier, en attente de validation",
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
      <>Quand toutes les interventions sont terminées, ouvrez le véhicule depuis <b>Livraison</b>, « À contrôler ».</>,
      <>Vérifiez chaque point. <b>Tout est conforme</b> remplit la liste, corrigez ensuite un point si besoin.</>,
      <><b>Conforme</b> : le véhicule est prêt à restituer et le client reçoit un e-mail, une seule fois.</>,
      <><b>Non conforme</b> : indiquez le motif, puis rouvrez une intervention ou créez une correction. Le client n’est pas prévenu.</>,
    ],
    note: "Ce contrôle n’est pas refait à la sortie : il est repris dans l’état des lieux signé.",
    image: "controle", size: [1280, 800], alt: "Contrôle qualité dans le dossier d’un véhicule",
  },
  {
    id: "restituer", title: "Rendre le véhicule", who: "Accueil, administratif, chef d’atelier, administrateur", can: isSupervisor,
    steps: [
      <>Dans <b>Livraison</b>, « Prêts à restituer », vérifiez la facture et le règlement.</>,
      <>Ouvrez le dossier et faites l’<b>état des lieux de sortie</b> : kilométrage, photos, quatre vérifications avec le client.</>,
      <>Faites signer le client, puis signez. Le véhicule est rendu et le document verrouillé.</>,
    ],
    note: "S’il reste une somme due, le service administratif confirme la livraison avec un motif (règlement différé, par exemple).",
    image: "restituer", size: [1280, 800], alt: "Vérifications avec le client à la sortie",
  },
  {
    id: "cloturer", title: "Clôturer un dossier", who: "Administratif, administrateur", can: isBilling,
    steps: [
      <>Un véhicule rendu reste dans <b>Livraison</b>, « Restitués, à clôturer », tant que son dossier n’est pas clos.</>,
      <>Émettez la facture ou enregistrez le règlement manquant, client ou assurance.</>,
      <>Quand tout est réglé, appuyez sur <b>Clôturer le dossier</b>.</>,
    ],
    note: "Seul l’administrateur peut clôturer avec un solde, en indiquant un motif. Un dossier clos peut être rouvert.",
    image: "cloturer", size: [1280, 800], alt: "Espace Livraison avec les dossiers restitués à clôturer",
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
          <p>Le parcours d’un véhicule, du devis à la clôture du dossier. Vos étapes sont en premier.</p>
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
