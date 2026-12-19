import { Link, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  FileText,
  ClipboardList,
  Bell,
  Users,
  Settings,
  ChevronDown,
  ArrowUpRight,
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
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useWorkshop } from "./workshop-provider";
import { VehicleDetail, NewVehicle, LoginModal } from "./workshop-dialogs";
import logo from "@/assets/logo-carrosserie-vendeville.png.asset.json";
import { supabase } from "@/integrations/supabase/client";
const nav = [
  { to: "/" as const, label: "Tableau de bord", icon: LayoutDashboard },
  { to: "/planning" as const, label: "Planning", icon: CalendarDays },
  { to: "/clients" as const, label: "Clients", icon: Users },
  { to: "/vehicules" as const, label: "Véhicules", icon: Car },
  { to: "/devis" as const, label: "Devis et factures", icon: FileText },
  { to: "/interventions" as const, label: "Interventions", icon: ClipboardList },
  { to: "/pieces" as const, label: "Pièces et fournisseurs", icon: Package },
  { to: "/rentabilite" as const, label: "Rentabilité", icon: TrendingUp },
  { to: "/objectifs" as const, label: "Objectifs", icon: Target },
  { to: "/notifications" as const, label: "Notifications", icon: Bell },
  { to: "/equipe" as const, label: "Équipe", icon: Users },
  { to: "/parametres" as const, label: "Paramètres", icon: Settings },
];
export function WorkshopShell({ children }: { children: ReactNode }) {
  const w = useWorkshop();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [mobile, setMobile] = useState(false);
  const technician = !w.demo && w.role === "technicien";
  // Rentabilité et objectifs : réservés à la direction (rôle responsable) ; visibles en démonstration avec des données fictives.
  const finance = w.demo || w.role === "responsable";
  const visibleNav = technician
    ? nav.filter((n) => n.to === "/interventions" || n.to === "/pieces" || n.to === "/notifications")
    : nav.filter((n) => finance || (n.to !== "/rentabilite" && n.to !== "/objectifs"));
  const title = technician ? "Mes interventions" : (nav.find((n) => n.to === pathname)?.label ?? "Atelier");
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
              <span>{n.label}</span>
              {n.label === "Notifications" && w.data.notifications.length > 0 && (
                <span className="nav-count">
                  {w.data.notifications.filter((n) => !n.read_at).length}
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
          {!technician && (
            <Link to="/parametres" className="help-link">
              <HelpCircle size={16} /> Aide et informations <ArrowUpRight size={14} />
            </Link>
          )}
          <div className="user-card">
            <span className="avatar">
              {w.demo ? "CD" : (w.user?.email ?? "U").slice(0, 2).toUpperCase()}
            </span>
            <div>
              <b>
                {w.demo
                  ? "Camille Durand"
                  : (w.data.people.find((p) => p.id === w.user?.id)?.display_name ?? "Mon compte")}
              </b>
              <span>
                {w.demo
                  ? "Accueil · Démonstration"
                  : w.roleLoading || w.authLoading
                    ? "Connexion en cours"
                    : w.roleError
                      ? "Erreur de chargement des droits"
                      : (w.role ?? "Aucun rôle attribué")}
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
              aria-label="Ouvrir les notifications"
              to="/notifications"
            >
              <Bell size={18} />
              <span />
            </Link>
            {w.demo ? (
              <button className="connect-button" onClick={w.enterLive}>
                {w.user ? "Ouvrir mes dossiers" : "Se connecter"} <ArrowUpRight size={13} />
              </button>
            ) : (
              <button
                className="icon-button"
                aria-label="Se déconnecter"
                onClick={async () => {
                  await w.logout();
                }}
              >
                <LogOut size={18} />
              </button>
            )}
          </div>
        </header>
        {!w.demo && (w.authLoading || w.roleLoading) ? (
          <main className="content">
            <div className="empty-state">
              <ShieldCheck size={38} />
              <h1>Connexion en cours</h1>
              <p>Nous vérifions votre compte et vos autorisations.</p>
            </div>
          </main>
        ) : !w.demo && w.roleError ? (
          <main className="content">
            <div className="empty-state">
              <ShieldCheck size={38} />
              <h1>Erreur de chargement des droits</h1>
              <p>Vos autorisations n’ont pas pu être vérifiées. Aucun rôle n’a été supposé.</p>
              <button className="button primary" onClick={w.retryRole}>
                Réessayer
              </button>
              <button className="button secondary" onClick={w.enterDemo}>
                Revenir à la démonstration
              </button>
            </div>
          </main>
        ) : !w.demo && !w.role ? (
          <main className="content">
            <div className="empty-state">
              <ShieldCheck size={38} />
              <h1>Aucun rôle attribué</h1>
              <p>Le responsable doit attribuer un rôle à ce compte avant l’accès aux dossiers.</p>
              <button className="button secondary" onClick={w.enterDemo}>
                Revenir à la démonstration
              </button>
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
            {w.demo ? "Données de démonstration" : "Dossiers de l’atelier"} · SMS simulés
          </span>
        </footer>
      </div>
      {w.selected && <VehicleDetail id={w.selected} />} {w.newOpen && <NewVehicle />}
      {w.loginOpen && <LoginModal />}
    </div>
  );
}
