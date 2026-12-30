import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { accountAdmin } from "@/lib/auth/admin.server";
import { createDocument, type SignatureSlot } from "@/lib/quote-pdf";
import { companySchema, quoteArchiveFolder, type Quote, type QuoteIssue } from "@/lib/quotes";

type Client = SupabaseClient<Database>;
type Review = { issues: QuoteIssue[]; quote: Quote; key: string; issuer: unknown };
export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const text = (e: unknown) => (e instanceof Error ? e.message : "Erreur inconnue").slice(0, 400);

/** Fige le devis : contrôles de la base, PDF unique archivé, puis statut « Finalisé ». `key` est l’état exact que le collaborateur a relu. */
export async function finalizeQuote(supabase: Client, actor: string, quoteId: string, key: string): Promise<{ ok: boolean; message: string }> {
  const admin = accountAdmin();
  let path = "";
  try {
    const { data, error } = await supabase.rpc("quote_finalization", { p_quote: quoteId });
    if (error) throw new Error(error.message);
    const review = data as unknown as Review;
    if (review.quote.status !== "Brouillon") return { ok: false, message: `Ce devis est déjà « ${review.quote.status} ».` };
    if (review.key !== key) return { ok: false, message: "Le devis a changé depuis votre vérification : relisez-le avant de le finaliser." };
    const blocking = review.issues.filter((i) => i.level === "bloquant");
    if (blocking.length) return { ok: false, message: `Impossible de finaliser le devis. À compléter : ${blocking.map((i) => i.message).join(" ; ")}.` };
    let slot: SignatureSlot | undefined;
    const pdf = await createDocument({ ...review.quote, type: "Devis", date: review.quote.created_at, accepted: null, onSignatureSlot: (s) => void (slot = s) }, companySchema.parse(review.issuer));
    if (!slot) throw new Error("L’emplacement de signature n’a pas pu être préparé");
    const bytes = new Uint8Array(pdf.output("arraybuffer"));
    const target = `${quoteArchiveFolder(review.quote.number)}/final-${randomUUID()}.pdf`;
    const saved = await admin.storage.from("archives").upload(target, bytes, { contentType: "application/pdf" });
    if (saved.error) throw new Error("Archivage du PDF impossible pour l’instant");
    path = target;
    const done = await admin.rpc("quote_finalized", { p_quote: quoteId, p_actor: actor, p_key: key, p_path: path, p_sha256: sha256(bytes), p_slot: slot });
    if (done.error) throw new Error(done.error.message);
    return { ok: true, message: `Devis ${review.quote.number} finalisé : il peut être envoyé au client.` };
  } catch (e) {
    // Un PDF qui n’a servi à aucun devis n’encombre pas les archives ; dans le doute, il est conservé.
    if (path) {
      const now = await admin.from("quotes").select("final_path").eq("id", quoteId).single();
      if (now.data?.final_path === path) return { ok: true, message: "Devis finalisé : il peut être envoyé au client." };
      if (now.data) await admin.storage.from("archives").remove([path]);
    }
    return { ok: false, message: text(e) };
  }
}

/** PDF figé à la finalisation, contrôlé par son empreinte ; absent sur les devis envoyés avant cette étape. */
export async function finalPdf(client: Client, quote: Pick<Quote, "final_path" | "final_sha256">): Promise<Uint8Array | null> {
  if (!quote.final_path) return null;
  const { data } = await client.storage.from("archives").download(quote.final_path);
  if (!data) throw new Error("Le PDF finalisé est inaccessible pour l’instant");
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (sha256(bytes) !== quote.final_sha256) throw new Error("Le PDF finalisé ne correspond pas à son empreinte : rien n’a été envoyé");
  return bytes;
}
