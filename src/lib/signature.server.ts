import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import logoAsset from "@/assets/logo-carrosserie-vendeville.png.asset.json";
import { accountAdmin } from "@/lib/auth/admin.server";
import { brevoConfig, brevoHeaders, brevoRecipients, brevoSender, brevoUrl, type BrevoConfig } from "@/lib/brevo.server";
import { documensoClient, documensoConfig, DocumensoError, type DocumensoClient, type Envelope } from "@/lib/documenso.server";
import { createDocument, type SignatureSlot } from "@/lib/quote-pdf";
import { companySchema, totals, type CompanyInfo, type Quote } from "@/lib/quotes";
import type { SignatureRequest } from "@/lib/signature";

type Client = SupabaseClient<Database>;
export type SignatureResult = { ok: boolean; message: string };
type Claim = { request: SignatureRequest; quote: Quote; issuer: unknown; valid_until: string; days: number };

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const text = (e: unknown) => (e instanceof Error ? e.message : "Erreur inconnue").slice(0, 400);
const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const frenchDay = (day: string) => day.split("-").reverse().join("/");
const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const folder = (id: string) => `signatures/${id}`;
const OFF = "La signature électronique n’est pas activée sur ce serveur.";
/** Brevo refuse une pièce jointe de 4 Mo ou plus. */
const MAX_ATTACHMENT = 3_900_000;

async function rpc<T = unknown>(client: Client, name: string, args: object): Promise<T> {
  const { data, error } = await client.rpc(name as never, args as never);
  if (error) throw new Error(error.message);
  return data as T;
}
async function read(admin: Client, id: string) {
  const { data, error } = await admin.from("signature_requests").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Demande de signature introuvable");
  return data;
}
/** Dépose une pièce une seule fois ; si elle existe déjà, c’est elle qui fait foi. */
async function deposit(admin: Client, bucket: "archives" | "dossiers", path: string, load: () => Promise<Uint8Array>) {
  const store = admin.storage.from(bucket);
  const known = await store.download(path);
  if (known.data) return new Uint8Array(await known.data.arrayBuffer());
  const bytes = await load();
  const { error } = await store.upload(path, bytes, { contentType: "application/pdf" });
  if (error) throw new Error("Archivage impossible pour l’instant");
  return bytes;
}

// ---------------------------------------------------------------- E-mails au client

type Mail = { subject: string; intro: string; button?: string; url?: string; outro: string; attachment?: { name: string; bytes: Uint8Array } };
/** « incertain » : Brevo n’a pas répondu, l’e-mail est peut-être parti. */
async function sendMail(brevo: BrevoConfig, c: Pick<Claim, "request" | "quote" | "valid_until">, issuer: CompanyInfo, mail: Mail): Promise<"sent" | "uncertain"> {
  const q = c.quote;
  const facts: [string, string][] = [
    ["Devis", q.number],
    ["Véhicule", q.vehicle],
    ["Montant TTC", euros(totals(q.lines, q.vat_rate).ttc)],
    ...(mail.url ? ([["Valable jusqu’au", frenchDay(c.valid_until)]] as [string, string][]) : []),
  ];
  const contact = [issuer.company_name, issuer.address, brevo.senderEmail].filter(Boolean);
  const html = `<div style="background:#f4f8fa;padding:24px 12px;font-family:Arial,sans-serif;color:#172b3b"><div style="max-width:560px;margin:auto;background:#fff;border-radius:12px;overflow:hidden">
<div style="background:#071326;padding:18px;text-align:center"><img src="https://app.carrosserie-cdv.fr${logoAsset.url}" alt="${escapeHtml(issuer.company_name)}" width="220" style="max-width:100%;height:auto;color:#fff"></div>
<div style="padding:26px"><p>Bonjour ${escapeHtml(q.customer_name)},</p><p>${escapeHtml(mail.intro)}</p>
<table style="width:100%;border-collapse:collapse;margin:18px 0">${facts.map(([k, v]) => `<tr><td style="padding:7px 0;color:#526475;border-bottom:1px solid #dce5ec">${k}</td><td style="padding:7px 0;text-align:right;font-weight:bold;border-bottom:1px solid #dce5ec">${escapeHtml(v)}</td></tr>`).join("")}</table>
${mail.url ? `<p style="text-align:center;margin:26px 0"><a href="${escapeHtml(mail.url)}" style="background:#0078be;color:#fff;text-decoration:none;font-weight:bold;padding:14px 22px;border-radius:8px;display:inline-block">${mail.button}</a></p>` : ""}
<p style="font-size:14px;color:#526475">${escapeHtml(mail.outro)}</p></div>
<div style="padding:16px 26px;border-top:1px solid #dce5ec;font-size:12px;color:#526475">${contact.map(escapeHtml).join("<br>")}</div></div></div>`;
  const plain = [`Bonjour ${q.customer_name},`, mail.intro, facts.map(([k, v]) => `${k} : ${v}`).join("\n"), ...(mail.url ? [`${mail.button} : ${mail.url}`] : []), mail.outro, contact.join("\n")].join("\n\n");
  let response: Response;
  try {
    response = await fetch(brevoUrl(brevo, "smtp/email"), {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
      headers: brevoHeaders(brevo, true),
      body: JSON.stringify({
        sender: brevoSender(brevo, issuer.company_name),
        replyTo: { email: brevo.senderEmail, name: issuer.company_name },
        to: brevoRecipients(brevo, [{ email: c.request.signer_email, name: c.request.signer_name }]),
        subject: mail.subject,
        textContent: plain,
        htmlContent: html,
        ...(mail.attachment ? { attachment: [{ name: mail.attachment.name, content: Buffer.from(mail.attachment.bytes).toString("base64") }] } : {}),
        tags: [`signature-${c.request.id}`],
      }),
    });
  } catch {
    return "uncertain";
  }
  // Le corps de la réponse peut contenir l’adresse du client : seul le code est conservé.
  if (!response.ok) throw new Error(`L’e-mail a été refusé par Brevo (${response.status})`);
  return "sent";
}

const invitation = (c: Claim, issuer: CompanyInfo, url: string, reminder = false): Mail => ({
  subject: `${reminder ? "Rappel · " : ""}Votre devis ${c.quote.number} à signer · ${issuer.company_name}`,
  intro: reminder ? "Votre devis attend toujours votre réponse. Vous pouvez le consulter, le télécharger, puis le signer ou le refuser en ligne." : "Votre devis est prêt. Vous pouvez le consulter, le télécharger, puis le signer ou le refuser en ligne, depuis un ordinateur ou un téléphone, sans créer de compte.",
  button: "Consulter et signer mon devis",
  url,
  outro: "Ce lien vous est personnel : ne le transférez pas. Une question ? Répondez simplement à cet e-mail. Vous recevrez une copie du devis signé.",
});

// ---------------------------------------------------------------- Envoi, relance, annulation

/** Envoie un devis en signature. `supabase` porte les droits du collaborateur ; la base réserve l’envoi et refuse les doublons. */
export async function sendForSignature(supabase: Client, input: { quoteId: string; email: string; amount: number }): Promise<SignatureResult> {
  const config = documensoConfig();
  if (!config) return { ok: false, message: OFF };
  const brevo = brevoConfig();
  if (!brevo) return { ok: false, message: "Envoi indisponible : la connexion Brevo est incomplète." };
  let claim: Claim;
  try {
    claim = await rpc<Claim>(supabase, "claim_signature", { p_quote: input.quoteId, p_email: input.email, p_amount: input.amount });
  } catch (e) {
    return { ok: false, message: text(e) };
  }
  const admin = accountAdmin();
  const documenso = documensoClient(config);
  const { request, quote } = claim;
  let envelopeId = "";
  try {
    const issuer = companySchema.parse(claim.issuer);
    let slot: SignatureSlot | undefined;
    const pdf = await createDocument({ ...quote, type: "Devis", date: quote.created_at, accepted: null, onSignatureSlot: (s) => void (slot = s) }, issuer);
    if (!slot) throw new Error("L’emplacement de signature n’a pas pu être préparé");
    const bytes = new Uint8Array(pdf.output("arraybuffer"));
    const path = `${folder(request.id)}/devis-original.pdf`;
    await deposit(admin, "archives", path, async () => bytes);
    envelopeId = await documenso.create({
      externalId: request.id,
      title: `Devis ${quote.number}`,
      fileName: `Devis-${quote.number}.pdf`,
      pdf: bytes,
      signer: { name: request.signer_name, email: request.signer_email },
      slot,
      days: claim.days,
    });
    const draft = await documenso.get(envelopeId);
    await rpc(admin, "signature_prepared", { p_id: request.id, p_envelope: envelopeId, p_item: draft.envelopeItems[0]?.id ?? "", p_path: path, p_sha256: sha256(bytes) });
    await documenso.distribute(envelopeId);
    const open = await documenso.get(envelopeId);
    const signer = open.recipients[0];
    if (open.status !== "PENDING" || open.recipients.length !== 1 || !signer) throw new Error("Documenso n’a pas ouvert le document à la signature");
    const mailed = await sendMail(brevo, claim, issuer, invitation(claim, issuer, documenso.signingUrl(signer.token)));
    const note = mailed === "uncertain" ? "E-mail à vérifier : la connexion a été interrompue pendant l’envoi. Relancez le client si besoin." : "";
    await rpc(admin, "signature_sent", { p_id: request.id, p_recipient: signer.id, p_expires: signer.expiresAt ?? null, p_note: note });
    return { ok: true, message: note || `Devis ${quote.number} envoyé pour signature à ${request.signer_email}.` };
  } catch (e) {
    // Rien n’est laissé ouvert à la signature : sans révocation confirmée, le contrôle périodique la reprendra.
    const message = text(e);
    try {
      if (envelopeId) await revoke(documenso, envelopeId);
      await rpc(admin, "signature_sync", { p_id: request.id, p_state: "erreur", p_note: message });
    } catch (again) {
      console.error("Demande de signature à reprendre", request.id, text(again));
    }
    return { ok: false, message: `Le devis n’a pas été envoyé. ${message}` };
  }
}

/** Révoque un document encore ouvert. Sans effet s’il est déjà clos ou jamais ouvert (brouillon inaccessible au client). */
async function revoke(documenso: DocumensoClient, envelopeId: string) {
  if ((await documenso.get(envelopeId)).status === "PENDING") await documenso.cancel(envelopeId, "Demande annulée par l’atelier");
}

export async function remindSignature(supabase: Client, id: string): Promise<SignatureResult> {
  const config = documensoConfig(), brevo = brevoConfig();
  if (!config || !brevo) return { ok: false, message: OFF };
  try {
    // Un devis déjà signé ou refusé ne doit pas être relancé.
    await syncSignature(id);
    const claim = await rpc<Claim>(supabase, "claim_signature_reminder", { p_id: id });
    const documenso = documensoClient(config);
    const signer = (await documenso.get(claim.request.envelope_id!)).recipients.find((r) => r.id === claim.request.recipient_id);
    if (!signer) throw new Error("Signataire introuvable chez Documenso");
    const issuer = companySchema.parse(claim.issuer);
    const sent = await sendMail(brevo, claim, issuer, invitation(claim, issuer, documenso.signingUrl(signer.token), true));
    return sent === "sent" ? { ok: true, message: `Relance envoyée à ${claim.request.signer_email}.` } : { ok: false, message: "Relance à vérifier : la connexion a été interrompue." };
  } catch (e) {
    return { ok: false, message: text(e) };
  }
}

export async function cancelSignature(supabase: Client, id: string, reason: string): Promise<SignatureResult> {
  try {
    await rpc(supabase, "cancel_signature", { p_id: id, p_reason: reason });
  } catch (e) {
    return { ok: false, message: text(e) };
  }
  const status = await syncSignature(id).catch(() => "annulation");
  return { ok: true, message: status === "annule" ? "Demande annulée : le lien du client ne permet plus de signer." : "Annulation enregistrée. Documenso ne répond pas encore : la révocation sera reprise automatiquement." };
}

// ---------------------------------------------------------------- Retour de signature

const running = new Map<string, Promise<string>>();
/** Aligne une demande sur l’état réel lu chez Documenso. Rejouable ; un seul contrôle à la fois par demande. */
export function syncSignature(id: string): Promise<string> {
  const known = running.get(id);
  if (known) return known;
  const job = sync(id).finally(() => running.delete(id));
  running.set(id, job);
  return job;
}

async function sync(id: string): Promise<string> {
  const config = documensoConfig();
  if (!config) throw new Error(OFF);
  const admin = accountAdmin();
  const documenso = documensoClient(config);
  const r = await read(admin, id);
  const state = (p_state: string, p_at: string | null = null, p_note = "") => rpc<string>(admin, "signature_sync", { p_id: id, p_state, p_at, p_note });
  if (r.status === "accepte") {
    await sendCopy(admin, id);
    return r.status;
  }
  if (["a_verifier", "refuse", "annule", "erreur"].includes(r.status)) return r.status;
  const stale = r.status === "preparation" && Date.now() - Date.parse(r.created_at) > 10 * 60_000;
  if (r.status === "preparation" && !stale) return r.status;
  if (!r.envelope_id) return state("erreur", null, "Envoi interrompu");

  let envelope: Envelope;
  try {
    envelope = await documenso.get(r.envelope_id);
    if (envelope.status === "PENDING" && (stale || r.status === "annulation")) {
      // Le client a pu signer entre-temps : l’état est relu après la révocation, et c’est lui qui compte.
      await documenso.cancel(r.envelope_id, "Demande annulée par l’atelier").catch(() => undefined);
      envelope = await documenso.get(r.envelope_id);
      if (envelope.status === "PENDING") throw new DocumensoError(0, "Révocation non confirmée par Documenso");
    }
  } catch (e) {
    await state("inchange", null, e instanceof DocumensoError && e.status === 404 ? "Document introuvable chez Documenso" : text(e));
    throw e;
  }
  const signer = envelope.recipients.find((x) => x.role === "SIGNER");
  switch (envelope.status) {
    case "COMPLETED":
      return complete(admin, documenso, r, envelope, signer);
    case "REJECTED":
      return state("refuse", signer?.signedAt ?? null, signer?.rejectionReason ?? "");
    case "CANCELLED":
      return stale ? state("erreur", null, "Envoi interrompu") : state("annule");
    case "DRAFT":
      return state(r.status === "annulation" ? "annule" : "erreur", null, "Envoi interrompu");
    default:
      if (signer?.expiresAt && Date.parse(signer.expiresAt) <= Date.now()) return state("expire");
      return state(signer?.readStatus === "OPENED" ? "consulte" : "inchange");
  }
}

/** Récupère et archive toutes les pièces, puis laisse la base décider si la signature vaut accord. */
async function complete(admin: Client, documenso: DocumensoClient, r: SignatureRequest, envelope: Envelope, signer: Envelope["recipients"][number] | undefined): Promise<string> {
  await rpc(admin, "signature_sync", { p_id: r.id, p_state: "signe", p_at: signer?.signedAt ?? envelope.completedAt ?? null });
  try {
    const item = r.envelope_item_id || envelope.envelopeItems[0]?.id || "";
    const at = (name: string) => `${folder(r.id)}/${name}.pdf`;
    const original = await documenso.original(item);
    const signed = await deposit(admin, "archives", at("devis-signe"), async () => {
      const bytes = await documenso.signed(item);
      if (!Buffer.from(bytes).includes("/ByteRange")) throw new Error("Le PDF reçu ne porte pas de cachet de signature");
      return bytes;
    });
    const certificate = await deposit(admin, "archives", at("certificat"), () => documenso.certificate(envelope.id));
    const audit = await deposit(admin, "archives", at("journal"), () => documenso.auditLog(envelope.id));
    const proof = `${r.case_id}/accord-signature-${r.id}.pdf`;
    await deposit(admin, "dossiers", proof, async () => signed);
    const status = await rpc<string>(admin, "signature_accept", {
      p_id: r.id,
      p_data: {
        envelope_id: envelope.id,
        external_id: envelope.externalId ?? "",
        recipient_id: signer?.id ?? null,
        signer_email: signer?.email ?? "",
        signed_at: signer?.signedAt ?? null,
        original_sha256: sha256(original),
        signed_path: at("devis-signe"), signed_sha256: sha256(signed),
        certificate_path: at("certificat"), certificate_sha256: sha256(certificate),
        audit_path: at("journal"), audit_sha256: sha256(audit),
        proof_path: proof,
      },
    });
    if (status === "accepte") await sendCopy(admin, r.id);
    return status;
  } catch (e) {
    // État intermédiaire « signé, contrôle en cours » : la réception reste bloquée et le contrôle périodique reprendra.
    await rpc(admin, "signature_sync", { p_id: r.id, p_state: "inchange", p_note: text(e) }).catch(() => undefined);
    throw e;
  }
}

/** Copie signée au client, une seule fois. Un échec d’e-mail ne remet jamais l’accord en cause. */
async function sendCopy(admin: Client, id: string) {
  const brevo = brevoConfig();
  if (!brevo) return;
  try {
    const request = await read(admin, id);
    if (request.copy_sent_at) return;
    const [quote, company, stored] = await Promise.all([
      admin.from("quotes").select("*").eq("id", request.quote_id).single(),
      admin.from("company_settings").select("*").eq("id", 1).single(),
      admin.storage.from("archives").download(request.signed_path!),
    ]);
    if (quote.error || company.error || !stored.data) throw new Error("pièces inaccessibles");
    const bytes = new Uint8Array(await stored.data.arrayBuffer());
    const heavy = bytes.length > MAX_ATTACHMENT;
    // Réservé une fois les pièces lues : une archive momentanément illisible laisse la copie à renvoyer.
    if (!(await rpc<boolean>(admin, "claim_signature_copy", { p_id: id }))) return;
    const q = quote.data as unknown as Quote;
    const sent = await sendMail(brevo, { request, quote: q, valid_until: "" }, companySchema.parse(company.data), {
      subject: `Votre devis ${q.number} signé`,
      intro: heavy ? "Nous avons bien reçu votre devis signé. Merci de votre confiance." : "Nous avons bien reçu votre devis signé. Vous en trouverez une copie en pièce jointe. Merci de votre confiance.",
      outro: "Nous vous contactons pour convenir du dépôt de votre véhicule.",
      ...(heavy ? {} : { attachment: { name: `Devis-${q.number}-signe.pdf`, bytes } }),
    });
    if (sent === "uncertain") throw new Error("connexion interrompue");
  } catch (e) {
    console.error("Copie signée non envoyée", id, text(e));
    await rpc(admin, "signature_sync", { p_id: id, p_state: "inchange", p_note: `Copie signée à renvoyer au client : ${text(e)}` }).catch(() => undefined);
  }
}

/** Contrôle périodique : rattrape les webhooks perdus, les envois interrompus et les révocations en attente. */
export async function reconcileSignatures(limit = 50) {
  const ids = await rpc<string[]>(accountAdmin(), "signature_pending", { p_limit: limit });
  let failed = 0;
  for (const id of ids) await syncSignature(id).catch(() => void failed++);
  return { checked: ids.length, failed };
}

// ---------------------------------------------------------------- Webhook

/** Un webhook n’est qu’un signal : son contenu n’est jamais cru, l’état est toujours relu chez Documenso. */
export async function receiveWebhook(body: unknown): Promise<"ignored" | "accepted"> {
  const b = body as { event?: unknown; payload?: { envelopeId?: unknown; status?: unknown; completedAt?: unknown; recipients?: { signingStatus?: unknown; readStatus?: unknown }[] } } | null;
  const envelope = b?.payload?.envelopeId;
  if (typeof envelope !== "string" || typeof b?.event !== "string" || !/^[A-Z0-9_]{3,60}$/.test(b.event) || envelope.length > 100) return "ignored";
  const progress = Array.isArray(b.payload?.recipients) ? b.payload.recipients.map((x) => `${String(x?.readStatus)}:${String(x?.signingStatus)}`) : [];
  const key = createHash("sha256").update(JSON.stringify([envelope, b.event, b.payload?.status, b.payload?.completedAt, progress])).digest("hex");
  const id = await rpc<string | null>(accountAdmin(), "signature_webhook", { p_envelope: envelope, p_event: b.event, p_key: key });
  if (!id) return "ignored";
  // Documenso n’attend que 10 s : l’archivage continue après la réponse, et le contrôle périodique couvre un arrêt.
  void syncSignature(id).catch((e) => console.error("Contrôle de signature à reprendre", id, text(e)));
  return "accepted";
}
