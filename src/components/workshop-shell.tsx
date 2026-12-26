import { isAdmin, isOffice, isTechnician, isWorker, roleLabels } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  FileText,
  ClipboardList,
  ClipboardCheck,
  Bell,
  Users,
  Settings,
  ChevronDown,
  ShieldCheck,
  Menu,
  Car,
  FlaskConical,
  LogOut,
  HelpCircle,
  ChevronRight,
  CalendarDays,
  Package,
  TrendingUp,
  Target,
  UserCog,
  Wrench,
  KeyRound,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useWorkshop } from "./workshop-provider";
import { VehicleDetail } from "./workshop-dialogs";
import { AssignDialog } from "./pilotage/assign";
import { TaskSheet } from "./pilotage/task-sheet";
import logo from "@/assets/logo-carrosserie-vendeville.png.asset.json";
const nav = [
  { to: "/" as const, label: "Tableau de bord", icon: LayoutDashboard },
  { to: "/reception" as const, label: "Réception", icon: KeyRound },
  { to: "/planning" as const, label: "Planning", icon: CalendarDays },
  { to: "/clients" as const, label: "Clients", icon: Users },
  { to: "/vehicules" as const, label: "Véhicules", icon: Car },
  { to: "/etats-des-lieux" as const, label: "États des lieux", icon: ClipboardCheck },
  { to: "/devis" as const, label: "Devis et factures", icon: FileText },
  { to: "/interventions" as const, label: "Pilotage atelier", icon: ClipboardList },
  { to: "/mes-interventions" as const, label: "Mes interventions", icon: Wrench },
  { to: "/pieces" as const, label: "Pièces et fournisseurs", icon: Package },
  { to: "/rentabilite" as const, label: "Rentabilité", icon: TrendingUp },
  { to: "/objectifs" as const, label: "Objectifs", icon: Target },
  { to: "/notifications" as const, label: "Notifications", icon: Bell },
  { to: "/equipe" as const, label: "Équipe", icon: Users },
  { to: "/utilisateurs" as const, label: "Utilisateurs", icon: UserCog },
  { to: "/parametres" as const, label: "Paramètres", icon: Settings },
  { to: "/aide" as const, label: "Aide", icon: HelpCircle },
];
export function WorkshopShell({ children }: { children: ReactNode }) {
  const w = useWorkshop();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [mobile, setMobile] = useState(false);
  const technician = !DEMO_BUILD && isTechnician(w.role);
  const admin = DEMO_BUILD || isAdmin(w.role);
  const office = DEMO_BUILD || isOffice(w.role);
  // Rentabilité, objectifs et comptes : administration. Devis : accueil et administration.
  const hidden = [
    ...(admin ? [] : ["/rentabilite", "/objectifs", "/utilisateurs"]),
    ...(office ? [] : ["/devis", "/parametres"]),
    ...(!DEMO_BUILD && isWorker(w.role) ? [] : ["/mes-interventions"]),
  ];
  const visibleNav = technician
    ? nav.filter((n) => ["/interventions", "/pieces", "/notifications", "/aide"].includes(n.to))
    : nav.filter((n) => !hidden.includes(n.to));
  const title = technician && !["/pieces", "/notifications", "/aide"].includes(pathname) ? "Mes interventions" : (nav.find((n) => n.to === pathname)?.label ?? "Atelier");
  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobile ? "mobile-open" : ""}`}>
        <Link to="/" className="brand" onClick={() => setMobile(false)}>
          <img
            className="brand-logo"
            src={logo.url}
            alt="Carrosserie de Vendeville — carrosserie, peinture, pare-brise"
            width={801}
            height={401}
          />
        </Link>
        <div className="workspace-label">ESPACE ATELIER</div>
        <nav>
          {visibleNav.map((n) => (
            <Link
              key={n.to}
              to={n.to}
              onClick={() => setMobile(false)}
              className={pathname === n.to ? "nav-item selected" : "nav-item"}
            >
              <n.icon size={18} />
              <span>{technician && n.to === "/interventions" ? "Mes interventions" : n.label}</span>
              {n.label === "Notifications" && w.unread > 0 && (
                <span className="nav-count">
                  {w.unread > 99 ? "99+" : w.unread}
                </span>
              )}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="workshop-health">
            <span className="live-dot" />
            Votre atelier, en un coup d’œil.<span>Du premier accueil à la restitution.</span>
          </div>
          <div className="user-card">
            <span className="avatar">
              {DEMO_BUILD ? "CD" : (w.user?.email ?? "U").slice(0, 2).toUpperCase()}
            </span>
            <div>
              <b>
                {DEMO_BUILD
                  ? "Camille Durand"
                  : (w.data.people.find((p) => p.id === w.user?.id)?.display_name ?? "Mon compte")}
              </b>
              <span>
                {DEMO_BUILD
                  ? "Accueil · Démonstration"
                  : w.roleLoading || w.authLoading
                    ? "Connexion en cours"
                    : w.roleError
                      ? "Erreur de chargement des droits"
                      : (w.role ? roleLabels[w.role] : "Aucun rôle attribué")}
              </span>
            </div>
            <ChevronDown size={15} />
          </div>
        </div>
      </aside>
      <div className="main-column">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-toggle"
              aria-label="Ouvrir le menu"
              onClick={() => setMobile(!mobile)}
            >
              <Menu size={20} />
            </button>
            <span>Mon atelier</span>
            <ChevronRight size={13} />
            <b>{title}</b>
          </div>
          <div className="topbar-actions">
            <span className="secure-label">
              <ShieldCheck size={14} /> Espace sécurisé
            </span>
            <Link
              className="icon-button notification-bell"
              aria-label={w.unread ? `Ouvrir les notifications, ${w.unread} non lues` : "Ouvrir les notifications"}
              to="/notifications"
            >
              <Bell size={18} />
              {w.unread > 0 && <span />}
            </Link>
            <button
              className="icon-button"
              aria-label="Se déconnecter"
              onClick={async () => {
                await w.logout();
              }}
            >
              <LogOut size={18} />
            </button>
          </div>
        </header>
        {!DEMO_BUILD && (w.authLoading || w.roleLoading) ? (
          <main className="content">
            <div className="empty-state">
              <ShieldCheck size={38} />
              <h1>Connexion en cours</h1>
              <p>Nous vérifions votre compte et vos autorisations.</p>
            </div>
          </main>
        ) : !DEMO_BUILD && w.roleError ? (
          <main className="content">
            <div className="empty-state">
              <ShieldCheck size={38} />
              <h1>Erreur de chargement des droits</h1>
              <p>Vos autorisations n’ont pas pu être vérifiées. Aucun rôle n’a été supposé.</p>
              <button className="button primary" onClick={w.retryRole}>
                Réessayer
              </button>
            </div>
          </main>
        ) : !DEMO_BUILD && !w.role ? (
          <main className="content">
            <div className="empty-state">
              <ShieldCheck size={38} />
              <h1>Aucun rôle attribué</h1>
              <p>L’administrateur doit attribuer un rôle à ce compte avant l’accès aux dossiers.</p>
            </div>
          </main>
        ) : (
          <main className="content">{children}</main>
        )}
        <footer className="app-footer">
          <span>
            <span className="live-dot" /> Carrosserie de Vendeville{" "}
            <span className="footer-separator">·</span> 21 rue de Faches, 59175 Vendeville
          </span>
          <span className="test-label">
            <FlaskConical size={13} />
            {DEMO_BUILD ? "Données de démonstration" : "Dossiers de l’atelier"} · SMS simulés
          </span>
        </footer>
      </div>
      {w.selected && <VehicleDetail key={w.selected} id={w.selected} />} {w.assigning && <AssignDialog key={w.assigning} id={w.assigning} />} {w.selectedTask && <TaskSheet key={w.selectedTask} id={w.selectedTask} />}
    </div>
  );
}
