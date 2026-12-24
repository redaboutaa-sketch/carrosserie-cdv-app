/**
 * Accès direct à l'API Brevo (https://api.brevo.com/v3), sans passerelle Lovable.
 * Côté serveur uniquement : la clé ne doit jamais apparaître dans le code client.
 *
 * Variables :
 *  - BREVO_API_KEY       (obligatoire pour envoyer)
 *  - BREVO_SENDER_EMAIL  (défaut : contact@carrosserie-cdv.fr, doit être un expéditeur validé chez Brevo)
 *  - BREVO_SENDER_NAME   (défaut : nom de l'entreprise passé par l'appelant)
 *  - BREVO_SANDBOX=true  (recette : Brevo valide la requête mais ne délivre rien — en-tête X-Sib-Sandbox: drop)
 *  - BREVO_TEST_RECIPIENT (recette : tous les destinataires sont remplacés par cette adresse)
 */
export const BREVO_DEFAULT_SENDER = "contact@carrosserie-cdv.fr";

export type BrevoConfig = {
  apiKey: string;
  baseUrl: string;
  senderEmail: string;
  senderName: string | null;
  sandbox: boolean;
  testRecipient: string | null;
};

export function brevoConfig(): BrevoConfig | null {
  const apiKey = process.env["BREVO_API_KEY"];
  if (!apiKey) return null;
  return {
    apiKey,
    baseUrl: (process.env["BREVO_BASE_URL"] || "https://api.brevo.com/v3").replace(/\/+$/, ""),
    senderEmail: process.env["BREVO_SENDER_EMAIL"] || BREVO_DEFAULT_SENDER,
    senderName: process.env["BREVO_SENDER_NAME"] || null,
    sandbox: process.env["BREVO_SANDBOX"] === "true",
    testRecipient: process.env["BREVO_TEST_RECIPIENT"] || null,
  };
}

export function brevoHeaders(config: BrevoConfig, json = false): Record<string, string> {
  return {
    ...(json ? { "Content-Type": "application/json" } : {}),
    Accept: "application/json",
    "api-key": config.apiKey,
    ...(config.sandbox ? { "X-Sib-Sandbox": "drop" } : {}),
  };
}

export function brevoUrl(config: BrevoConfig, path: string): string {
  return `${config.baseUrl}/${path.replace(/^\/+/, "")}`;
}

export function brevoSender(config: BrevoConfig, fallbackName: string) {
  return { name: config.senderName ?? fallbackName, email: config.senderEmail };
}

/** En recette, redirige tous les envois vers l'adresse de test (aucun vrai client contacté). */
export function brevoRecipients(config: BrevoConfig, to: { email: string; name?: string }[]) {
  if (!config.testRecipient) return to;
  return [{ email: config.testRecipient, name: `[TEST] ${to.map((r) => r.email).join(", ")}` }];
}
