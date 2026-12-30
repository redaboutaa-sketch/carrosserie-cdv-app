/**
 * Envoi des e-mails de l’application, côté serveur uniquement.
 *
 * SMTP_HOST renseigné : envoi par la boîte de l’entreprise (Hostinger), sans pixel de suivi ni réécriture des liens.
 * Sinon : Brevo, comme auparavant.
 *
 * Variables SMTP :
 *  - SMTP_HOST (smtp.hostinger.com), SMTP_PORT (465 par défaut ; 587 impose STARTTLS)
 *  - SMTP_USERNAME, SMTP_PASSWORD (boîte complète et son mot de passe)
 *  - SMTP_FROM_ADDRESS (défaut : SMTP_USERNAME), SMTP_FROM_NAME (défaut : nom de l’entreprise)
 *  - SMTP_REPLY_TO (facultatif)
 *  - MAIL_TEST_RECIPIENT (recette : tous les envois sont remplacés par cette adresse)
 */
import nodemailer from "nodemailer";
import { brevoConfig, brevoHeaders, brevoRecipients, brevoSender, brevoUrl, type BrevoConfig } from "@/lib/brevo.server";

export type SmtpConfig = { host: string; port: number; user: string; password: string; senderEmail: string; senderName: string | null; replyTo: string | null; testRecipient: string | null };
export type Mailer = { kind: "smtp"; smtp: SmtpConfig; senderEmail: string } | { kind: "brevo"; brevo: BrevoConfig; senderEmail: string };
export type Message = {
  to: { email: string; name: string };
  /** Nom d’expéditeur, sauf réglage contraire du serveur. */
  company: string;
  subject: string;
  text: string;
  html: string;
  attachment?: { name: string; bytes: Uint8Array } | undefined;
  tags: string[];
  /** Identifiant propre à cette tentative : une même demande garde le même Message-ID. */
  key: string;
};
/** « incertain » : la connexion a été coupée après la remise, l’e-mail est peut-être parti ; il ne faut pas le renvoyer d’office. */
export type Delivery = { status: "sent"; id: string } | { status: "refused"; reason: string } | { status: "uncertain" };

/** Taille d’une pièce jointe acceptée par tous les services utilisés. */
export const MAX_ATTACHMENT = 3_900_000;
export const MAIL_OFF = "Envoi indisponible : la connexion e-mail du serveur est incomplète.";

export function mailer(): Mailer | null {
  const env = (name: string) => (process.env[name] ?? "").trim();
  if (env("SMTP_HOST")) {
    const user = env("SMTP_USERNAME"), password = process.env["SMTP_PASSWORD"] ?? "", port = Number(env("SMTP_PORT") || "465");
    const senderEmail = env("SMTP_FROM_ADDRESS") || user;
    // Une configuration incomplète ne bascule pas en silence vers l’autre service.
    if (!user || !password || !senderEmail.includes("@") || !Number.isInteger(port)) return null;
    return { kind: "smtp", senderEmail, smtp: { host: env("SMTP_HOST"), port, user, password, senderEmail, senderName: env("SMTP_FROM_NAME") || null, replyTo: env("SMTP_REPLY_TO") || null, testRecipient: env("MAIL_TEST_RECIPIENT") || null } };
  }
  const brevo = brevoConfig();
  return brevo && { kind: "brevo", brevo, senderEmail: brevo.senderEmail };
}

type SmtpError = { code?: string; command?: string; responseCode?: number };
/** Refus certain (rien n’est parti) ou coupure pendant la remise du message. */
export function smtpFailure(e: unknown): Delivery {
  const { code = "", command = "", responseCode } = (e ?? {}) as SmtpError;
  if (code === "EAUTH") return { status: "refused", reason: "connexion à la boîte d’envoi refusée" };
  // Le texte de la réponse peut contenir l’adresse du client : seul le code est conservé.
  if (responseCode) return { status: "refused", reason: `refus du serveur d’envoi (${responseCode})` };
  if (["ECONNREFUSED", "EDNS", "ETLS", "EENVELOPE"].includes(code) || command === "CONN") return { status: "refused", reason: "serveur d’envoi injoignable" };
  return { status: "uncertain" };
}

async function smtp(c: SmtpConfig, m: Message): Promise<Delivery> {
  const transport = nodemailer.createTransport({
    host: c.host, port: c.port, secure: c.port === 465, requireTLS: c.port !== 465,
    auth: { user: c.user, pass: c.password },
    tls: { minVersion: "TLSv1.2" },
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 45_000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  try {
    const info = await transport.sendMail({
      from: { name: c.senderName ?? m.company, address: c.senderEmail },
      replyTo: { name: m.company, address: c.replyTo ?? c.senderEmail },
      to: c.testRecipient ? { name: `[TEST] ${m.to.email}`, address: c.testRecipient } : { name: m.to.name, address: m.to.email },
      subject: m.subject, text: m.text, html: m.html,
      messageId: `<${m.key.replace(/[^A-Za-z0-9.-]/g, "-")}@${c.senderEmail.split("@")[1]}>`,
      ...(m.attachment ? { attachments: [{ filename: m.attachment.name, content: Buffer.from(m.attachment.bytes), contentType: "application/pdf" }] } : {}),
    });
    return { status: "sent", id: info.messageId };
  } catch (e) {
    return smtpFailure(e);
  } finally {
    transport.close();
  }
}

async function viaBrevo(c: BrevoConfig, m: Message): Promise<Delivery> {
  try {
    const response = await fetch(brevoUrl(c, "smtp/email"), {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
      headers: brevoHeaders(c, true),
      body: JSON.stringify({
        sender: brevoSender(c, m.company),
        replyTo: { email: c.senderEmail, name: m.company },
        to: brevoRecipients(c, [m.to]),
        subject: m.subject,
        textContent: m.text,
        htmlContent: m.html,
        ...(m.attachment ? { attachment: [{ name: m.attachment.name, content: Buffer.from(m.attachment.bytes).toString("base64") }] } : {}),
        tags: m.tags,
      }),
    });
    if (!response.ok) return { status: "refused", reason: `refus de Brevo (${response.status})` };
    const result = (await response.json()) as { messageId?: string };
    return { status: "sent", id: result.messageId ?? "" };
  } catch {
    return { status: "uncertain" };
  }
}

export const deliver = (m: Mailer, message: Message): Promise<Delivery> => (m.kind === "smtp" ? smtp(m.smtp, message) : viaBrevo(m.brevo, message));

export const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
