import { isAdmin, isBilling, isLead, isOffice, isTechnician, isWorker, roleLabels } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { Link, useRouterState, type LinkProps } from "@tanstack/react-router";
import {
  LayoutDashboard,
  FileText,
  CheckCheck,
  FolderOpen,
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
  ListChecks,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Role } from "@/lib/workshop";
import { useWorkshop } from "./workshop-provider";
import { AssignDialog } from "./pilotage/assign";
import { TaskSheet } from "./pilotage/task-sheet";
import logo from "@/assets/logo-carrosserie-vendeville.png.asset.json";
type Item = { to: LinkProps["to"] & string; label: string; icon: typeof Bell; show: (role: Role | null) => boolean };
const all = () => true;
const desk = (r: Role | null) => !isTechnician(r);
/** Le parcours d’abord ; le reste est rangé par rubrique. Les droits restent contrôlés par la base. */
const nav: { title?: string; items: Item[] }[] = [
  { items: [
    { to: "/", label: "Accueil", icon: LayoutDashboard, show: desk },
    { to: "/reception", label: "Réception", icon: KeyRound, show: desk },
    { to: "/dossiers", label: "Dossiers véhicules", icon: FolderOpen, show: desk },
    { to: "/atelier", label: "Atelier et planning", icon: CalendarDays, show: desk },
    { to: "/mes-interventions", label: "Mes interventions", icon: Wrench, show: isWorker },
    { to: "/livraison", label: "Livraison", icon: CheckCheck, show: desk },
    { to: "/pieces", label: "Pièces", icon: Package, show: isTechnician },
    { to: "/notifications", label: "Notifications", icon: Bell, show: isTechnician },
  ] },
  { title: "Gestion", items: [
    { to: "/clients", label: "Clients", icon: Users, show: desk },
    { to: "/vehicules", label: "Véhicules", icon: Car, show: desk },
    { to: "/devis", label: "Devis et factures", icon: FileText, show: isOffice },
    { to: "/pieces", label: "Pièces et fournisseurs", icon: Package, show: desk },
    { to: "/etats-des-lieux", label: "États des lieux", icon: ClipboardCheck, show: desk },
    { to: "/notifications", label: "Notifications", icon: Bell, show: desk },
  ] },
  { title: "Administration", items: [
    { to: "/rentabilite", label: "Rentabilité", icon: TrendingUp, show: isAdmin },
    { to: "/objectifs", label: "Objectifs", icon: Target, show: isAdmin },
    { to: "/qualite", label: "Qualité des données", icon: ListChecks, show: (r) => isLead(r) || isBilling(r) },
    { to: "/utilisateurs", label: "Utilisateurs", icon: UserCog, show: isAdmin },
    { to: "/parametres", label: "Paramètres", icon: Settings, show: isOffice },
  ] },
  { items: [{ to: "/aide", label: "Aide", icon: HelpCircle, show: all }] },
];
const isOnlyTechnician = (n: Item) => n.show === isTechnician || n.show === isWorker;
export function WorkshopShell({ children }: { children: ReactNode }) {
  const w = useWorkshop();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [mobile, setMobile] = useState(false);
  const technician = !DEMO_BUILD && isTechnician(w.role);
  const groups = nav
    .map((g) => ({ ...g, items: g.items.filter((n) => (DEMO_BUILD ? !isOnlyTechnician(n) : n.show(w.role))) }))
    .filter((g) => g.items.length);
  const current = (to: string) => (to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`));
  const title = /^\/dossiers\/./.test(pathname) ? "Dossier véhicule" : technician && pathname === "/" ? "Mes interventions" : (groups.flatMap((g) => g.items).find((n) => current(n.to))?.label ?? "Atelier");
  const link = (n: Item) => (
    <Link key={n.to} to={n.to} onClick={() => setMobile(false)} className={current(n.to) || (technician && pathname === "/" && n.to === "/mes-interventions") ? "nav-item selected" : "nav-item"}>
      <n.icon size={18} />
      <span>{n.label}</span>
      {n.label === "Notifications" && w.unread > 0 && <span className="nav-count">{w.unread > 99 ? "99+" : w.unread}</span>}
    </Link>
  );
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
          {groups.map((g, i) => g.title ? (
            <details key={g.title} className="nav-group" open={g.title === "Gestion" || g.items.some((n) => current(n.to))}>
              <summary>{g.title}<ChevronDown size={14} /></summary>
              {g.items.map(link)}
            </details>
          ) : <div key={i}>{g.items.map(link)}</div>)}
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
            {DEMO_BUILD ? "Données de démonstration" : "Dossiers de l’atelier"}
          </span>
        </footer>
      </div>
      {w.assigning && <AssignDialog key={w.assigning} id={w.assigning} />} {w.selectedTask && <TaskSheet key={w.selectedTask} id={w.selectedTask} />}
    </div>
  );
}
