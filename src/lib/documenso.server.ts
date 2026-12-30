/**
 * Adaptateur Documenso (instance auto-hébergée, API v2 documentée sur /api/v2/openapi.json).
 * Côté serveur uniquement : la clé API ne doit jamais apparaître dans le code client.
 *
 * Variables :
 *  - DOCUMENSO_ENABLED=true      (sinon la signature en ligne est absente de l'application)
 *  - DOCUMENSO_API_URL           (ex. https://signature.carrosserie-cdv.fr/api/v2)
 *  - DOCUMENSO_API_KEY           (jeton de l'équipe Documenso)
 *  - DOCUMENSO_WEBHOOK_SECRET    (reçu dans l'en-tête X-Documenso-Secret)
 *  - DOCUMENSO_SYNC_SECRET       (appel du contrôle périodique)
 *  - DOCUMENSO_LIVE=true         (envois commerciaux ; sinon seules les adresses de test ci-dessous sont acceptées)
 *  - DOCUMENSO_TEST_RECIPIENTS   (adresses autorisées en mode test, séparées par des virgules)
 *
 * Le code à usage unique envoyé par Documenso au signataire est toujours exigé : Documenso doit disposer d’un SMTP.
 */
import { timingSafeEqual, createHash } from "node:crypto";
import { z } from "zod";
import type { SignatureSlot } from "@/lib/quote-pdf";

export type DocumensoConfig = { apiUrl: string; apiKey: string; webhookSecret: string; syncSecret: string; live: boolean; testRecipients: string[] };

export function documensoConfig(): DocumensoConfig | null {
  const apiUrl = (process.env["DOCUMENSO_API_URL"] ?? "").replace(/\/+$/, "");
  const apiKey = process.env["DOCUMENSO_API_KEY"] ?? "";
  const webhookSecret = process.env["DOCUMENSO_WEBHOOK_SECRET"] ?? "";
  if (process.env["DOCUMENSO_ENABLED"] !== "true" || !apiUrl || !apiKey || webhookSecret.length < 32) return null;
  return { apiUrl, apiKey, webhookSecret, syncSecret: process.env["DOCUMENSO_SYNC_SECRET"] ?? "", live: process.env["DOCUMENSO_LIVE"] === "true", testRecipients: (process.env["DOCUMENSO_TEST_RECIPIENTS"] ?? "").toLowerCase().split(",").map((v) => v.trim()).filter(Boolean) };
}
/** Tant que les envois commerciaux ne sont pas activés, aucun vrai client ne peut être contacté. */
export const recipientAllowed = (c: DocumensoConfig, email: string) => c.live || c.testRecipients.includes(email.trim().toLowerCase());

/** Comparaison en temps constant ; un secret attendu vide ne valide jamais rien. */
export function sameSecret(received: string | null, expected: string) {
  if (!received || expected.length < 32) return false;
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(received), digest(expected));
}

/** `status` vaut 0 quand Documenso n’a pas répondu : le résultat de l’appel est alors inconnu. */
export class DocumensoError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const recipientSchema = z.object({
  id: z.number(),
  email: z.string(),
  name: z.string(),
  role: z.string(),
  token: z.string(),
  readStatus: z.string(),
  signingStatus: z.string(),
  signedAt: z.string().nullish(),
  expiresAt: z.string().nullish(),
  rejectionReason: z.string().nullish(),
  authOptions: z.object({ accessAuth: z.array(z.string()).nullish() }).nullish(),
});
const envelopeSchema = z.object({
  id: z.string(),
  status: z.string(),
  externalId: z.string().nullish(),
  completedAt: z.string().nullish(),
  recipients: z.array(recipientSchema),
  envelopeItems: z.array(z.object({ id: z.string() })),
});
export type Envelope = z.infer<typeof envelopeSchema>;

export function documensoClient(config: DocumensoConfig, fetcher: typeof fetch = fetch) {
  async function call(method: "GET" | "POST", path: string, body?: object | FormData): Promise<Response> {
    // Seules les lectures sont reprises : rejouer une création ou un envoi pourrait créer un doublon.
    const attempts = method === "GET" ? 3 : 1;
    for (let i = 1; ; i++) {
      let failure: DocumensoError;
      try {
        const form = body instanceof FormData;
        const response = await fetcher(config.apiUrl + path, {
          method,
          redirect: "error",
          signal: AbortSignal.timeout(method === "GET" ? 15_000 : 30_000),
          headers: { Accept: "application/json", Authorization: config.apiKey, ...(body && !form ? { "Content-Type": "application/json" } : {}) },
          ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
        });
        if (response.ok) return response;
        // Le message de Documenso est court et sans jeton ; le corps complet n’est jamais journalisé.
        const detail = z.object({ message: z.string() }).safeParse(await response.json().catch(() => null));
        failure = new DocumensoError(response.status, `Documenso a refusé la demande (${response.status})${detail.success ? ` : ${detail.data.message.slice(0, 200)}` : ""}`);
      } catch {
        failure = new DocumensoError(0, "Documenso ne répond pas");
      }
      if (i >= attempts || (failure.status > 0 && failure.status < 500 && failure.status !== 429)) throw failure;
      await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** i));
    }
  }
  const json = async <T>(schema: z.ZodType<T>, response: Response): Promise<T> => {
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new DocumensoError(0, "Réponse de Documenso illisible");
    return parsed.data;
  };
  const file = async (path: string) => {
    const buffer: ArrayBuffer | null = await (await call("GET", path)).arrayBuffer().catch(() => null);
    if (!buffer) throw new DocumensoError(0, "Téléchargement interrompu");
    const bytes = new Uint8Array(buffer);
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new DocumensoError(0, "Le fichier reçu de Documenso n’est pas un PDF");
    return bytes;
  };
  const id = encodeURIComponent;
  return {
    /** Crée le document avec son unique signataire et ses champs. Rien n’est encore accessible au client. */
    async create(input: { externalId: string; title: string; fileName: string; pdf: Uint8Array; signer: { name: string; email: string }; slot: SignatureSlot; days: number }) {
      const form = new FormData();
      form.set(
        "payload",
        JSON.stringify({
          type: "DOCUMENT",
          title: input.title,
          externalId: input.externalId,
          recipients: [
            {
              ...input.signer,
              role: "SIGNER",
              // Sans le code reçu à cette adresse, Documenso refuse la signature.
              accessAuth: ["TWO_FACTOR_AUTH"],
              fields: [
                { type: "SIGNATURE", page: input.slot.page, ...input.slot.signature },
                { type: "DATE", page: input.slot.page, ...input.slot.date },
              ],
            },
          ],
          meta: {
            language: "fr",
            timezone: "Europe/Paris",
            dateFormat: "dd/MM/yyyy HH:mm",
            // Les e-mails au client partent de l’application ; Documenso n’en envoie aucun.
            distributionMethod: "NONE",
            emailSettings: Object.fromEntries(
              ["recipientSigningRequest", "recipientRemoved", "recipientSigned", "documentPending", "documentCompleted", "documentDeleted", "ownerDocumentCompleted", "ownerRecipientExpired", "ownerDocumentCreated"].map((k) => [k, false]),
            ),
            uploadSignatureEnabled: false,
            envelopeExpirationPeriod: { unit: "day", amount: input.days },
          },
        }),
      );
      form.append("files", new File([input.pdf as BlobPart], input.fileName, { type: "application/pdf" }));
      return (await json(z.object({ id: z.string().min(1) }), await call("POST", "/envelope/create", form))).id;
    },
    /** Ouvre le document à la signature. */
    distribute: async (envelopeId: string) => void (await call("POST", "/envelope/distribute", { envelopeId })),
    get: async (envelopeId: string) => json(envelopeSchema, await call("GET", `/envelope/${id(envelopeId)}`)),
    cancel: async (envelopeId: string, reason: string) => void (await call("POST", "/envelope/cancel", { envelopeId, reason })),
    original: (itemId: string) => file(`/envelope/item/${id(itemId)}/download?version=original`),
    signed: (itemId: string) => file(`/envelope/item/${id(itemId)}/download?version=signed`),
    certificate: (envelopeId: string) => file(`/envelope/${id(envelopeId)}/certificate/download`),
    auditLog: (envelopeId: string) => file(`/envelope/${id(envelopeId)}/audit-log/download`),
    /** Date à laquelle ce signataire a saisi le code reçu par e-mail, d’après le journal de Documenso ; `null` si aucun code n’a été validé. */
    async codeValidated(envelopeId: string, signer: { id: number; email: string }) {
      const page = z.object({ data: z.array(z.object({ type: z.string(), createdAt: z.string(), data: z.unknown() })), totalPages: z.number() });
      for (let n = 1; n <= 20; n++) {
        const log = await json(page, await call("GET", `/envelope/${id(envelopeId)}/audit-log?page=${n}&perPage=100&orderByColumn=createdAt&orderByDirection=desc`));
        const found = log.data.find((e) => {
          const d = z.object({ recipientId: z.number(), recipientEmail: z.string(), method: z.string().optional() }).safeParse(e.data);
          return e.type === "DOCUMENT_ACCESS_AUTH_2FA_VALIDATED" && d.success && d.data.recipientId === signer.id && d.data.recipientEmail.toLowerCase() === signer.email.toLowerCase() && d.data.method === "email";
        });
        if (found) return found.createdAt;
        if (n >= log.totalPages) return null;
      }
      return null;
    },
    signingUrl: (token: string) => `${new URL(config.apiUrl).origin}/sign/${id(token)}`,
  };
}
export type DocumensoClient = ReturnType<typeof documensoClient>;
