/**
 * Abstraction fournisseur IA (côté serveur uniquement).
 * Les règles métier ne connaissent que `AiProvider.completeJson` : changer de fournisseur ou de modèle
 * se fait par variables d'environnement, sans toucher à la logique des devis.
 *
 * Variables :
 *  - AI_REVIEW_ENABLED   "true" pour activer (désactivé par défaut)
 *  - AI_PROVIDER         "deepseek" (seul fournisseur implémenté)
 *  - DEEPSEEK_API_KEY    secret, jamais exposé au client
 *  - DEEPSEEK_BASE_URL   défaut https://api.deepseek.com (API compatible OpenAI)
 *  - DEEPSEEK_MODEL      défaut deepseek-flash
 *  - AI_TIMEOUT_MS       délai par tentative (défaut 30000)
 *  - AI_MAX_RETRIES      nouvelles tentatives sur 429/5xx/coupure (défaut 2)
 *  - AI_MAX_OUTPUT_TOKENS plafond de la réponse (défaut 800)
 */
import type { z } from "zod";

export type AiUsage = { promptTokens: number; completionTokens: number; cacheHitTokens: number };

export type AiJsonRequest<T> = {
  /** Étiquette de journalisation (aucune donnée métier) */
  task: string;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  maxOutputTokens?: number;
};

export type AiJsonResult<T> = { data: T; usage: AiUsage; latencyMs: number; model: string };

export interface AiProvider {
  readonly name: string;
  completeJson<T>(request: AiJsonRequest<T>): Promise<AiJsonResult<T>>;
}

export type AiErrorKind =
  | "disabled"
  | "not_configured"
  | "auth"
  | "credits"
  | "rate_limited"
  | "unavailable"
  | "timeout"
  | "invalid_request"
  | "invalid_response";

export class AiError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string,
    readonly httpStatus?: number,
  ) {
    super(message);
    this.name = "AiError";
  }
}

type FetchLike = typeof fetch;

export type DeepSeekOptions = {
  apiKey: string;
  baseUrl?: string | undefined;
  model?: string | undefined;
  timeoutMs?: number;
  maxRetries?: number;
  maxOutputTokens?: number;
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  log?: (entry: Record<string, unknown>) => void;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const defaultLog = (entry: Record<string, unknown>) => console.info(JSON.stringify({ ai: entry }));

function errorForStatus(status: number, body: string): AiError {
  const detail = body.slice(0, 200);
  if (status === 401 || status === 403) return new AiError("auth", `Clé DeepSeek refusée (${status})`, status);
  if (status === 402) return new AiError("credits", "Solde DeepSeek insuffisant", status);
  if (status === 429) return new AiError("rate_limited", "Limite DeepSeek atteinte", status);
  if (status === 400 || status === 422) return new AiError("invalid_request", `Requête refusée (${status}) : ${detail}`, status);
  return new AiError("unavailable", `DeepSeek indisponible (${status})`, status);
}

const RETRYABLE: ReadonlySet<AiErrorKind> = new Set(["rate_limited", "unavailable", "timeout", "invalid_response"]);

/** Client DeepSeek (API compatible OpenAI, mode JSON, mode « thinking » désactivé pour un coût maîtrisé). */
export class DeepSeekProvider implements AiProvider {
  readonly name = "deepseek";
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly maxOutputTokens: number;
  private readonly fetchImpl: FetchLike;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly log: (entry: Record<string, unknown>) => void;

  constructor(private readonly options: DeepSeekOptions) {
    this.baseUrl = (options.baseUrl || "https://api.deepseek.com").replace(/\/+$/, "");
    this.model = options.model || "deepseek-flash";
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.maxRetries = Math.max(0, Math.min(options.maxRetries ?? 2, 5));
    this.maxOutputTokens = options.maxOutputTokens ?? 800;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? defaultSleep;
    this.log = options.log ?? defaultLog;
  }

  async completeJson<T>(request: AiJsonRequest<T>): Promise<AiJsonResult<T>> {
    const started = Date.now();
    let lastError: AiError = new AiError("unavailable", "Aucune tentative");
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (attempt > 0) await this.sleep(Math.min(8_000, 500 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 250));
      try {
        const result = await this.once(request);
        this.log({
          task: request.task,
          provider: this.name,
          model: this.model,
          status: "ok",
          attempts: attempt + 1,
          latencyMs: Date.now() - started,
          ...result.usage,
        });
        return { ...result, latencyMs: Date.now() - started, model: this.model };
      } catch (error) {
        lastError =
          error instanceof AiError
            ? error
            : error instanceof Error && error.name === "AbortError"
              ? new AiError("timeout", "Délai DeepSeek dépassé")
              : new AiError("unavailable", "Connexion à DeepSeek impossible");
        if (!RETRYABLE.has(lastError.kind)) break;
      }
    }
    this.log({
      task: request.task,
      provider: this.name,
      model: this.model,
      status: "error",
      kind: lastError.kind,
      httpStatus: lastError.httpStatus,
      latencyMs: Date.now() - started,
    });
    throw lastError;
  }

  private async once<T>(request: AiJsonRequest<T>): Promise<{ data: T; usage: AiUsage }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        signal: controller.signal,
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.options.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          thinking: { type: "disabled" },
          response_format: { type: "json_object" },
          temperature: 0.2,
          max_tokens: Math.min(request.maxOutputTokens ?? this.maxOutputTokens, this.maxOutputTokens),
          stream: false,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.user },
          ],
        }),
      });
      if (!response.ok) throw errorForStatus(response.status, await response.text().catch(() => ""));
      const payload = (await response.json()) as {
        choices?: { message?: { content?: string | null }; finish_reason?: string }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_cache_hit_tokens?: number };
      };
      const choice = payload.choices?.[0];
      const content = choice?.message?.content?.trim() ?? "";
      // DeepSeek peut renvoyer un contenu vide (JSON non reconnu) ou tronqué (finish_reason=length).
      if (!content) throw new AiError("invalid_response", "Réponse IA vide");
      if (choice?.finish_reason === "length") throw new AiError("invalid_response", "Réponse IA tronquée");
      let parsed: unknown;
      try {
        parsed = JSON.parse(content);
      } catch {
        throw new AiError("invalid_response", "Réponse IA illisible (JSON invalide)");
      }
      const validated = request.schema.safeParse(parsed);
      if (!validated.success) throw new AiError("invalid_response", "Réponse IA hors format attendu");
      return {
        data: validated.data,
        usage: {
          promptTokens: payload.usage?.prompt_tokens ?? 0,
          completionTokens: payload.usage?.completion_tokens ?? 0,
          cacheHitTokens: payload.usage?.prompt_cache_hit_tokens ?? 0,
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

function intEnv(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** Fournisseur configuré, ou erreur explicite (revue désactivée / non configurée). */
export function getAiProvider(): AiProvider {
  if (process.env["AI_REVIEW_ENABLED"] !== "true") throw new AiError("disabled", "Revue IA désactivée");
  const provider = (process.env["AI_PROVIDER"] || "deepseek").toLowerCase();
  if (provider !== "deepseek") throw new AiError("not_configured", `Fournisseur IA inconnu : ${provider}`);
  const apiKey = process.env["DEEPSEEK_API_KEY"];
  if (!apiKey) throw new AiError("not_configured", "DEEPSEEK_API_KEY manquante");
  return new DeepSeekProvider({
    apiKey,
    baseUrl: process.env["DEEPSEEK_BASE_URL"],
    model: process.env["DEEPSEEK_MODEL"],
    timeoutMs: intEnv("AI_TIMEOUT_MS", 30_000),
    maxRetries: intEnv("AI_MAX_RETRIES", 2),
    maxOutputTokens: intEnv("AI_MAX_OUTPUT_TOKENS", 800),
  });
}
