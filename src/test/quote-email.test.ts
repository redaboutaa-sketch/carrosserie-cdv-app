import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { sendQuoteEmailForId } from "@/lib/quote-email.server";

const quoteId = "11111111-1111-4111-8111-111111111111";
const attemptId = "22222222-2222-4222-8222-222222222222";
const quote = {
  id: quoteId,
  number: "D-2026-TEST",
  case_id: "33333333-3333-4333-8333-333333333333",
  customer_name: "Client fictif",
  customer_email: "client.fictif@example.fr",
  customer_address: "Adresse fictive",
  vehicle: "Renault Clio · TEST-123",
  lines: [{ kind: "T1", label: "Intervention fictive", qty: 1, unit_price: 95 }],
  vat_rate: 20,
  status: "Brouillon",
  accepted_at: null,
  accepted_method: null,
  accepted_by: null,
  accepted_proof_path: "",
  sent_at: null,
  sent_by: null,
  send_status: "En cours",
  send_error: "",
  send_provider_id: "",
  send_attempted_at: null,
  send_attempt_id: attemptId,
  send_origin: "",
  created_at: "2026-12-13T10:00:00Z",
};
const issuer = {
  company_name: "Société fictive de test",
  address: "Adresse fictive",
  legal_form: "Forme fictive",
  capital: "Test",
  siret: "00000000000000",
  vat_number: "TEST",
  insurance: "Assurance fictive",
};

function mockSupabase(finished: string[]) {
  return {
    rpc: vi.fn(async (name: string, args: { p_status?: string }) => {
      if (name === "claim_quote_send")
        return { data: { status: "send", attempt_id: attemptId, quote, issuer }, error: null };
      if (name === "finish_quote_send") {
        finished.push(args.p_status ?? "");
        return { data: null, error: null };
      }
      throw new Error(`RPC inattendu : ${name}`);
    }),
  } as unknown as SupabaseClient<Database>;
}

describe("envoi Brevo du devis", () => {
  beforeEach(() => {
    vi.stubEnv("BREVO_API_KEY", "cle-brevo-de-test");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("joint un vrai PDF et marque Envoyé seulement après acceptation de Brevo", async () => {
    let requestBody: { to: { email: string }[]; attachment: { name: string; content: string }[] } | undefined;
    let requestUrl = "";
    let requestHeaders: Record<string, string> = {};
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      requestUrl = url;
      requestHeaders = init.headers as Record<string, string>;
      requestBody = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ messageId: "brevo-test" }), { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const finished: string[] = [];
    const result = await sendQuoteEmailForId(mockSupabase(finished), quoteId);
    expect(result.status).toBe("sent");
    expect(requestUrl).toBe("https://api.brevo.com/v3/smtp/email");
    expect(requestHeaders["api-key"]).toBe("cle-brevo-de-test");
    expect(requestHeaders["Authorization"]).toBeUndefined();
    expect(requestHeaders["X-Sib-Sandbox"]).toBeUndefined();
    expect(requestBody?.to[0]?.email).toBe("client.fictif@example.fr");
    expect(requestBody?.attachment[0]?.name).toBe("Devis-D-2026-TEST.pdf");
    expect(requestBody?.attachment[0]?.content.length).toBeGreaterThan(500);
    expect(finished).toEqual(["Envoyé"]);
  });

  it("en recette, redirige vers l’adresse de test et active le mode sandbox Brevo", async () => {
    vi.stubEnv("BREVO_SANDBOX", "true");
    vi.stubEnv("BREVO_TEST_RECIPIENT", "recette@example.org");
    let body: { to: { email: string }[] } | undefined;
    let sentHeaders: Record<string, string> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        body = JSON.parse(String(init.body));
        sentHeaders = init.headers as Record<string, string>;
        return new Response(JSON.stringify({ messageId: "brevo-sandbox" }), { status: 201 });
      }),
    );
    const result = await sendQuoteEmailForId(mockSupabase([]), quoteId);
    expect(result.status).toBe("sent");
    expect(body?.to).toHaveLength(1);
    expect(body?.to[0]?.email).toBe("recette@example.org");
    expect(sentHeaders["X-Sib-Sandbox"]).toBe("drop");
  });

  it("enregistre un échec explicite quand Brevo refuse la demande", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("refus de test", { status: 400 })));
    const finished: string[] = [];
    const result = await sendQuoteEmailForId(mockSupabase(finished), quoteId);
    expect(result.status).toBe("error");
    expect(result.message).toContain("Échec Brevo (400)");
    expect(finished).toEqual(["Échec"]);
  });

  it("bloque la relance sur Résultat à vérifier après une coupure réseau", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("coupure fictive"); }));
    const finished: string[] = [];
    const result = await sendQuoteEmailForId(mockSupabase(finished), quoteId);
    expect(result.status).toBe("uncertain");
    expect(result.message).toContain("Résultat à vérifier");
    expect(finished).toEqual(["Résultat à vérifier"]);
  });

  it("laisse le PDF disponible sans appeler la base si Brevo est incomplet", async () => {
    vi.stubEnv("BREVO_API_KEY", "");
    const finished: string[] = [];
    const client = mockSupabase(finished);
    const result = await sendQuoteEmailForId(client, quoteId);
    expect(result.status).toBe("unavailable");
    expect(result.message).toContain("PDF reste téléchargeable");
    expect(client.rpc).not.toHaveBeenCalled();
  });
});
