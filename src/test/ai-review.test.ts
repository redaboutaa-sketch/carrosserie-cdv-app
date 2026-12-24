import { afterEach, describe, expect, it, vi } from "vitest";
import { AiError, DeepSeekProvider, getAiProvider } from "@/lib/ai/provider.server";
import {
  buildReviewPayload,
  formatReview,
  redact,
  REVIEW_FOOTER,
  resetReviewRateLimit,
  reviewResponseSchema,
  takeReviewToken,
} from "@/lib/quote-review.server";

const okBody = (content: string, finish = "stop") =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content }, finish_reason: finish }],
      usage: { prompt_tokens: 120, completion_tokens: 40, prompt_cache_hit_tokens: 0 },
    }),
    { status: 200 },
  );
const validReview = JSON.stringify({
  resume: "Total 100 € HT, 20 € TVA, 120 € TTC.",
  points: [{ categorie: "pieces", detail: "La ligne 2 n’a pas de référence." }],
});

function provider(fetchImpl: typeof fetch, extra: Partial<ConstructorParameters<typeof DeepSeekProvider>[0]> = {}) {
  return new DeepSeekProvider({
    apiKey: "cle-fictive",
    fetchImpl,
    sleep: async () => undefined,
    log: () => undefined,
    ...extra,
  });
}
const request = { task: "test", system: "s", user: "u", schema: reviewResponseSchema };

describe("DeepSeekProvider (API simulée)", () => {
  it("appelle l’API compatible OpenAI en mode JSON sans « thinking » et valide la réponse", async () => {
    let url = "";
    let init: RequestInit | undefined;
    const fetchImpl = vi.fn(async (u: string | URL | Request, i?: RequestInit) => {
      url = String(u);
      init = i;
      return okBody(validReview);
    }) as unknown as typeof fetch;
    const result = await provider(fetchImpl).completeJson(request);
    expect(url).toBe("https://api.deepseek.com/chat/completions");
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe("deepseek-flash");
    expect(body.thinking).toEqual({ type: "disabled" });
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.max_tokens).toBe(800);
    expect((init?.headers as Record<string, string>)["Authorization"]).toBe("Bearer cle-fictive");
    expect(result.data.points[0]?.categorie).toBe("pieces");
    expect(result.usage).toEqual({ promptTokens: 120, completionTokens: 40, cacheHitTokens: 0 });
  });

  it("réessaie avec backoff sur 429 / 503 puis réussit", async () => {
    const responses = [new Response("", { status: 429 }), new Response("", { status: 503 }), okBody(validReview)];
    const sleep = vi.fn(async () => undefined);
    const fetchImpl = vi.fn(async () => responses.shift()!) as unknown as typeof fetch;
    const result = await provider(fetchImpl, { sleep }).completeJson(request);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(result.data.resume).toContain("120 €");
  });

  it("n’insiste pas sur 402 (solde) ni 401 (clé)", async () => {
    for (const [status, kind] of [
      [402, "credits"],
      [401, "auth"],
    ] as const) {
      const fetchImpl = vi.fn(async () => new Response("non", { status })) as unknown as typeof fetch;
      await expect(provider(fetchImpl).completeJson(request)).rejects.toMatchObject({ kind, httpStatus: status });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
  });

  it("abandonne après le nombre maximal de tentatives", async () => {
    const fetchImpl = vi.fn(async () => new Response("", { status: 500 })) as unknown as typeof fetch;
    await expect(provider(fetchImpl, { maxRetries: 2 }).completeJson(request)).rejects.toMatchObject({ kind: "unavailable" });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("rejette une réponse vide, tronquée, non JSON ou hors schéma", async () => {
    for (const body of [okBody("   "), okBody(validReview, "length"), okBody("pas du json"), okBody('{"resume":""}')]) {
      const fetchImpl = vi.fn(async () => body.clone()) as unknown as typeof fetch;
      await expect(provider(fetchImpl, { maxRetries: 0 }).completeJson(request)).rejects.toMatchObject({
        kind: "invalid_response",
      });
    }
  });

  it("interrompt un appel trop long (timeout)", async () => {
    const fetchImpl = vi.fn(
      (_u: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        }),
    ) as unknown as typeof fetch;
    await expect(provider(fetchImpl, { timeoutMs: 10, maxRetries: 0 }).completeJson(request)).rejects.toMatchObject({
      kind: "timeout",
    });
  });

  it("journalise latence et consommation sans contenu métier", async () => {
    const log = vi.fn();
    await provider(vi.fn(async () => okBody(validReview)) as unknown as typeof fetch, { log }).completeJson(request);
    const entry = log.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(entry).toMatchObject({ task: "test", status: "ok", promptTokens: 120, completionTokens: 40 });
    expect(typeof entry["latencyMs"]).toBe("number");
    expect(JSON.stringify(entry)).not.toContain("Total 100");
  });
});

describe("configuration IA", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("est désactivée par défaut et exige une clé", () => {
    vi.stubEnv("AI_REVIEW_ENABLED", "");
    expect(() => getAiProvider()).toThrow(AiError);
    vi.stubEnv("AI_REVIEW_ENABLED", "true");
    vi.stubEnv("DEEPSEEK_API_KEY", "");
    expect(() => getAiProvider()).toThrowError(/DEEPSEEK_API_KEY/);
    vi.stubEnv("DEEPSEEK_API_KEY", "cle");
    expect(getAiProvider().name).toBe("deepseek");
  });
});

describe("minimisation des données envoyées à l’IA", () => {
  const source = {
    status: "Envoyé",
    vat_rate: 20,
    accepted_method: null,
    sent_at: "2026-12-01T10:00:00Z",
    customer_name: "Jeanne Fictive",
    customer_email: "jeanne.fictive@example.fr",
    customer_address: "12 rue Imaginaire, 59000 Lille",
    vehicle: "Peugeot 208 AB-123-CD",
    lines: [
      { kind: "Main-d’œuvre", label: "Débosselage aile pour Jeanne Fictive (06 12 34 56 78)", qty: 2, unit_price: 50 },
      { kind: "Pièce", label: "Pare-choc AB-123-CD VIN VF3ABCDEFGH123456", qty: 1, unit_price: 0 },
    ],
  };

  it("ne transmet ni nom, adresse, e-mail, téléphone, immatriculation, VIN ni véhicule", () => {
    const json = JSON.stringify(buildReviewPayload(source, ["Peinture 60 € HT (par heure)"]));
    for (const secret of ["Jeanne", "Fictive", "jeanne.fictive", "Imaginaire", "06 12 34 56 78", "AB-123-CD", "VF3ABCDEFGH123456", "Peugeot"])
      expect(json).not.toContain(secret);
    expect(json).toContain('"email_renseigne":true');
    expect(json).toContain("Débosselage aile");
    expect(json).toContain('"prix_unitaire_ht":0');
  });

  it("expurge les formats usuels", () => {
    expect(redact("contact: a.b@c.fr, +33 6 12 34 56 78, 1234 AB 59")).toBe("contact: [email], [tel], [immat]");
  });
});

describe("mise en forme et limitation", () => {
  it("termine toujours par la confirmation humaine", () => {
    const text = formatReview({ resume: "R", points: [] });
    expect(text.endsWith(REVIEW_FOOTER)).toBe(true);
    expect(formatReview(JSON.parse(validReview))).toContain("- Pièces : La ligne 2");
  });

  it("limite le nombre de revues par utilisateur", () => {
    resetReviewRateLimit();
    const now = 1_000_000;
    for (let i = 0; i < 3; i++) expect(takeReviewToken("u1", now, 3, 60_000)).toBe(true);
    expect(takeReviewToken("u1", now, 3, 60_000)).toBe(false);
    expect(takeReviewToken("u2", now, 3, 60_000)).toBe(true);
    expect(takeReviewToken("u1", now + 60_001, 3, 60_000)).toBe(true);
  });
});
