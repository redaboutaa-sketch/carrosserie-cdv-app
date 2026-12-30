import { CategoriesSettings } from "@/components/pilotage/categories-settings";
import { isAdmin } from "@/lib/roles";
import { DEMO_BUILD } from "@/lib/demo";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { useEffect, useState } from "react";
import { FlaskConical, ShieldCheck, MessageSquare, MapPin, Database, Check, Mail, Building2 } from "lucide-react";
import { WorkshopShell } from "@/components/workshop-shell";
import { useWorkshop } from "@/components/workshop-provider";
import { useQuotes } from "@/components/quotes-provider";
import type { CompanyInfo } from "@/lib/quotes";
import { RatesSettings } from "@/components/rates-settings";
import { RetentionSettings } from "@/components/retention-settings";
import { PlanningSettingsForm } from "@/components/planning-settings";

export const Route = createFileRoute("/parametres")({
  validateSearch: z.object({ tab: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Paramètres · Carrosserie de Vendeville" },
      { name: "description", content: "Informations légales de l’atelier, sécurité, e-mails et SMS simulés." },
      { property: "og:title", content: "Paramètres de votre atelier" },
      { property: "og:description", content: "Votre atelier et les paramètres de notification." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Settings,
});

function CompanySettings() {
  const w = useWorkshop();
  const s = useQuotes();
  const [form, setForm] = useState<CompanyInfo>(s.company);
  useEffect(() => setForm(s.company), [s.company]);
  const canEdit = !DEMO_BUILD && isAdmin(w.role);
  const fields: { key: keyof CompanyInfo; label: string; help?: string }[] = [
    { key: "company_name", label: "Société" },
    { key: "address", label: "Adresse de l’émetteur" },
    { key: "legal_form", label: "Forme juridique", help: "Reprenez la forme juridique indiquée sur votre justificatif d’immatriculation." },
    { key: "capital", label: "Capital social", help: "Indiquez le montant et la devise tels qu’ils figurent sur vos documents officiels." },
    { key: "siret", label: "SIRET de la société émettrice · 14 chiffres", help: "Utilisez le SIRET de l’établissement émetteur, et non le SIREN à 9 chiffres." },
    { key: "vat_number", label: "N° de TVA intracommunautaire", help: "Renseignez votre numéro officiel de TVA, pas le taux appliqué aux devis." },
    { key: "insurance", label: "Assureur et référence du contrat professionnel", help: "Reprenez le nom de l’assureur et la référence du contrat sur votre attestation professionnelle." },
  ];
  return (
    <section className="section-card">
      <div className="section-row">
        <h2><Building2 size={18} /> Informations légales de l’émetteur</h2>
        {!canEdit && <span className="badge">Modification réservée au responsable</span>}
      </div>
      <p>Ces informations sont reprises sur les nouveaux devis et figées dans chaque nouvelle facture.</p>
      <p>Aucune valeur légale n’est renseignée automatiquement. Saisissez uniquement les informations confirmées par vos documents officiels ; laissez les autres champs vides.</p>
      {s.missingCompanyFields.length > 0 && (
        <div className="alert-box">
          <ShieldCheck size={18} />
          <div>
            <b>Informations requises avant envoi ou facturation</b>
            <p>{s.missingCompanyFields.join(", ")}</p>
          </div>
        </div>
      )}
      <form onSubmit={async (e) => { e.preventDefault(); await s.saveCompany(form); }}>
        <div className="form-grid">
          {fields.map((field) => (
            <label className="form-field" key={field.key}>
              <span id={`company-${field.key}-label`}>{field.label}</span>
              <input
                id={`company-${field.key}`}
                aria-labelledby={`company-${field.key}-label`}
                aria-describedby={field.help ? `company-${field.key}-help` : undefined}
                value={form[field.key]}
                disabled={!canEdit}
                placeholder="À renseigner avec une information confirmée"
                inputMode={field.key === "siret" ? "numeric" : undefined}
                maxLength={field.key === "siret" ? 14 : 500}
                onChange={(e) => setForm((current) => ({ ...current, [field.key]: e.target.value }))}
              />
              {field.help && <small id={`company-${field.key}-help`}>{field.help}</small>}
            </label>
          ))}
        </div>
        {canEdit && (
          <button className="button primary" disabled={s.savingCompany}>
            {s.savingCompany ? "Enregistrement…" : "Enregistrer les informations confirmées"}
          </button>
        )}
      </form>
    </section>
  );
}

function Settings() {
  const w = useWorkshop();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const tab = search.tab === "tarifs" ? "tarifs" : search.tab === "planning" ? "planning" : search.tab === "categories" ? "categories" : "general";
  return (
    <WorkshopShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow">VOTRE ESPACE DE TRAVAIL</div>
          <h1>Paramètres</h1>
          <p>Un atelier organisé. Des données protégées.</p>
        </div>
      </div>
      <div className="vehicle-tabs quote-tabs">
        {(["general", "tarifs", "planning", "categories"] as const).map((t) => (
          <button
            key={t}
            className={tab === t ? "selected" : ""}
            onClick={() => void navigate({ to: ".", search: t === "general" ? {} : { tab: t } })}
          >
            {t === "general" ? "Général" : t === "tarifs" ? "Tarifs et prestations" : t === "planning" ? "Horaires et postes" : "Catégories d’intervention"}
          </button>
        ))}
      </div>
      {tab === "tarifs" ? <RatesSettings /> : tab === "planning" ? <PlanningSettingsForm /> : tab === "categories" ? <CategoriesSettings /> : (
      <div className="settings-grid">
        <div>
          <CompanySettings />
          <RetentionSettings />
          <section className="section-card">
            <h2>Notifications client</h2>
            <div className="settings-row">
              <Mail size={22} />
              <div>
                <b>E-mail de fin de travaux</b>
                <p>Envoi automatique après validation du devis et fin de toutes les interventions. Expéditeur : contact@carrosserie-cdv.fr.</p>
              </div>
              <span className="badge success">Activé</span>
            </div>
            <div className="settings-row">
              <FlaskConical size={22} />
              <div><b>SMS simulé</b><p>Les SMS simulés sont enregistrés sans envoyer de message réel.</p></div>
              <span className="badge success">Activé</span>
            </div>
            <div className="settings-row">
              <MessageSquare size={22} />
              <div><b>SMS de restitution automatique</b><p>Un seul enregistrement simulé automatique par dossier.</p></div>
              <Check size={16} />
            </div>
            <div className="settings-row">
              <ShieldCheck size={22} />
              <div><b>Protection contre les doublons</b><p>La relance manuelle est réservée à l’accueil et au responsable.</p></div>
            </div>
            <h3 style={{ marginTop: 20, fontSize: 12 }}>Contenu du SMS simulé</h3>
            <div className="settings-address">Bonjour [Prénom], votre [Marque] [Modèle] est prêt à être récupéré à la Carrosserie de Vendeville, 21 rue de Faches, 59175 Vendeville. À bientôt !</div>
            <p>Les SMS réels restent désactivés tant qu’aucun prestataire réel n’est configuré.</p>
          </section>
          <section className="section-card">
            <h2>Données de l’atelier</h2>
            <div className="settings-row">
              <Database size={22} />
              <div>
                <b>{DEMO_BUILD ? "Démonstration temporaire" : "Base de données sécurisée"}</b>
                <p>{DEMO_BUILD ? "Les véhicules, clients et collaborateurs sont fictifs. Les modifications disparaissent après une actualisation." : "Les dossiers sont conservés avec des accès contrôlés selon les rôles."}</p>
              </div>
            </div>
          </section>
        </div>
        <section className="section-card" style={{ height: "fit-content" }}>
          <h2>Carrosserie de Vendeville</h2>
          <div className="settings-row"><MapPin size={22} /><div><b>Adresse de l’atelier</b><p>21 rue de Faches<br />59175 Vendeville</p></div></div>
          <div className="settings-row"><ShieldCheck size={22} /><div><b>Accès réservés à l’équipe</b><p>Comptes individuels, rôles et historique horodaté des actions.</p></div></div>
          <h3 style={{ marginTop: 24, fontSize: 12 }}>Besoin d’un repère ?</h3>
          <p style={{ marginTop: 10, lineHeight: 1.9, fontSize: 11, color: "var(--muted-foreground)" }}>
            1. Enregistrez le véhicule.<br />2. Envoyez le devis ou enregistrez un accord externe.<br />3. Activez et assignez les interventions.<br />4. Suivez les pièces et les réparations.<br />5. Enregistrez la restitution.
          </p>
        </section>
      </div>
      )}
    </WorkshopShell>
  );
}
