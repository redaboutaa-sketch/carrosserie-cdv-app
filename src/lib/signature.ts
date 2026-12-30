import type { Tables } from "@/integrations/supabase/types";

/** Demande de signature électronique d’un devis. L’état technique ne vaut jamais accord : seul le statut du devis fait foi. */
export type SignatureRequest = Tables<"signature_requests">;
export type SignatureStatus =
  | "preparation" | "envoye" | "consulte" | "signe" | "accepte" | "a_verifier" | "refuse" | "expire" | "annulation" | "annule" | "erreur";

export const signatureLabels: Record<SignatureStatus, string> = {
  preparation: "Envoi en cours",
  envoye: "Envoyé pour signature",
  consulte: "Consulté · signature attendue",
  signe: "Signé · contrôle en cours",
  accepte: "Signé et accepté",
  a_verifier: "Signature à vérifier",
  refuse: "Refusé par le client",
  expire: "Lien expiré",
  annulation: "Annulation en cours",
  annule: "Demande annulée",
  erreur: "Erreur d’envoi",
};
export const signatureLabel = (status: string) => signatureLabels[status as SignatureStatus] ?? "";
/** Une demande vivante bloque tout nouvel envoi en signature du même devis. */
export const signatureActive = (status: string) => ["preparation", "envoye", "consulte", "signe"].includes(status);
export const signatureWaiting = (status: string) => status === "envoye" || status === "consulte";

/** Filtres de la page Devis : libellé, clé du compteur et états correspondants. */
export const signatureFilters = [
  { key: "a_envoyer", label: "À envoyer" },
  { key: "en_attente", label: "En attente de signature" },
  { key: "signes", label: "Signés" },
  { key: "refuses", label: "Refusés" },
  { key: "expires", label: "Expirés" },
  { key: "erreurs", label: "À vérifier" },
] as const;
export type SignatureFilter = (typeof signatureFilters)[number]["key"];
