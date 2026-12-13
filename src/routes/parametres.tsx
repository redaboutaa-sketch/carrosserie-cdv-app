import { createFileRoute } from "@tanstack/react-router";
import {
  FlaskConical,
  ShieldCheck,
  MessageSquare,
  MapPin,
  Database,
  Check,
  Mail,
} from "lucide-react";
import { WorkshopShell } from "@/components/workshop-shell";
import { useWorkshop } from "@/components/workshop-provider";
export const Route = createFileRoute("/parametres")({
  head: () => ({
    meta: [
      { title: "Paramètres · Carrosserie de Vendeville" },
      {
        name: "description",
        content: "Informations de l’atelier, sécurité, e-mails Brevo et configuration SMS test.",
      },
      { property: "og:title", content: "Paramètres de votre atelier" },
      { property: "og:description", content: "Votre atelier et les paramètres de notification." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Settings,
});
function Settings() {
  const w = useWorkshop();
  return (
    <WorkshopShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow">VOTRE ESPACE DE TRAVAIL</div>
          <h1>Paramètres</h1>
          <p>Un atelier organisé. Des données protégées.</p>
        </div>
      </div>
      <div className="settings-grid">
        <div>
          <section className="section-card">
            <h2>Notifications client</h2>
            <div className="settings-row">
              <Mail size={22} />
              <div>
                <b>E-mail de fin de travaux</b>
                <p>
                  Envoi automatique après la dernière intervention terminée, à l’adresse de la fiche
                  client. Expéditeur : contact@carrosserie-cdv.fr.
                </p>
              </div>
              <span className="badge success">Brevo connecté</span>
            </div>
            <div className="settings-row">
              <FlaskConical size={22} />
              <div>
                <b>Mode test SMS</b>
                <p>Les SMS sont enregistrés sans envoyer de message réel.</p>
              </div>
              <span className="badge success">Activé</span>
            </div>
            <div className="settings-row">
              <MessageSquare size={22} />
              <div>
                <b>SMS de restitution automatique</b>
                <p>
                  Déclenché après la dernière intervention terminée. Un seul enregistrement
                  automatique par dossier.
                </p>
              </div>
              <Check size={16} />
            </div>
            <div className="settings-row">
              <ShieldCheck size={22} />
              <div>
                <b>Protection contre les doublons</b>
                <p>La relance manuelle est réservée à l’accueil et au responsable.</p>
              </div>
            </div>
            <h3 style={{ marginTop: 20, fontSize: 12 }}>Message envoyé au client</h3>
            <div className="settings-address">
              Bonjour [Prénom], votre [Marque] [Modèle] est prêt à être récupéré à la Carrosserie de
              Vendeville, 21 rue de Faches, 59175 Vendeville. À bientôt !
            </div>
            <p>
              Les SMS réels restent désactivés. Le choix et la connexion d’un prestataire (Twilio ou
              OVHcloud SMS) sont nécessaires avant leur activation.
            </p>
          </section>
          <section className="section-card">
            <h2>Données de l’atelier</h2>
            <div className="settings-row">
              <Database size={22} />
              <div>
                <b>{w.demo ? "Démonstration temporaire" : "Lovable Cloud"}</b>
                <p>
                  {w.demo
                    ? "Les véhicules, clients et collaborateurs sont fictifs. Les modifications disparaissent après une actualisation."
                    : "Les dossiers sont conservés avec des accès contrôlés selon les rôles."}
                </p>
              </div>
            </div>
            <div className="settings-actions">
              {w.demo ? (
                <button className="button primary" onClick={w.enterLive}>
                  Ouvrir mes dossiers réels
                </button>
              ) : (
                <button className="button secondary" onClick={w.enterDemo}>
                  Ouvrir la démonstration
                </button>
              )}
            </div>
          </section>
        </div>
        <section className="section-card" style={{ height: "fit-content" }}>
          <h2>Carrosserie de Vendeville</h2>
          <div className="settings-row">
            <MapPin size={22} />
            <div>
              <b>Adresse de l’atelier</b>
              <p>
                21 rue de Faches
                <br />
                59175 Vendeville
              </p>
            </div>
          </div>
          <div className="settings-row">
            <ShieldCheck size={22} />
            <div>
              <b>Accès réservés à l’équipe</b>
              <p>Comptes individuels, trois rôles et historique horodaté des actions.</p>
            </div>
          </div>
          <h3 style={{ marginTop: 24, fontSize: 12 }}>Besoin d’un repère ?</h3>
          <p
            style={{
              marginTop: 10,
              lineHeight: 1.9,
              fontSize: 11,
              color: "var(--muted-foreground)",
            }}
          >
            1. Enregistrez le véhicule.
            <br />
            2. Validez le devis avec le client.
            <br />
            3. Activez et assignez les interventions.
            <br />
            4. Suivez les pièces et les réparations.
            <br />
            5. Enregistrez la restitution.
          </p>
        </section>
      </div>
    </WorkshopShell>
  );
}
