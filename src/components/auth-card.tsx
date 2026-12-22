import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import logo from "@/assets/logo-carrosserie-vendeville.png.asset.json";

/** Habillage commun aux seules pages publiques (connexion, mot de passe). Aucune donnée métier. */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-logo">
          <img
            src={logo.url}
            alt="Carrosserie de Vendeville — carrosserie, peinture, pare-brise"
            width={801}
            height={401}
          />
        </div>
        <div className="auth-body">
          <h1>{title}</h1>
          {children}
          <p className="form-hint">
            <ShieldCheck size={15} aria-hidden="true" />
            Espace professionnel réservé aux collaborateurs autorisés de la Carrosserie de Vendeville.
          </p>
        </div>
      </section>
    </main>
  );
}
