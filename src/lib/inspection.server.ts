import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { accountAdmin } from "@/lib/auth/admin.server";
import {
  brevoConfig,
  brevoHeaders,
  brevoRecipients,
  brevoSender,
  brevoUrl,
} from "@/lib/brevo.server";
import { createInspectionPdf } from "@/lib/inspection-pdf";
import {
  BUCKET,
  compactPath,
  kindLabels,
  parseContext,
  parseData,
  reference,
  type Inspection,
  type InspectionKind,
  type Photo,
  type Signature,
} from "@/lib/inspections";

type Client = SupabaseClient<Database>;
/** Brevo refuse une pièce jointe de 4 Mo ou plus. */
export const MAX_ATTACHMENT = 3_900_000;
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Lit la fiche avec les droits de l’appelant : un compte non autorisé ne trouve rien. */
async function readInspection(supabase: Client, id: string): Promise<Inspection> {
  const { data, error } = await supabase.from("inspections").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Fiche introuvable");
  return {
    ...data,
    kind: data.kind as InspectionKind,
    status: data.status as Inspection["status"],
    data: parseData(data.data),
    snapshot: data.snapshot ? parseContext(data.snapshot) : null,
  };
}

async function readBytes(supabase: Client, path: string) {
  const { data } = await supabase.storage.from(BUCKET).download(path);
  return data ? new Uint8Array(await data.arrayBuffer()) : null;
}

/**
 * Génère le PDF d’une fiche signée à partir du contenu verrouillé en base, puis le dépose une seule fois avec son empreinte.
 * Le dépôt utilise la clé serveur : aucun compte ne peut déposer ou remplacer un PDF lui-même.
 */
export async function archiveInspectionPdf(
  supabase: Client,
  id: string,
  actorId: string,
): Promise<void> {
  const inspection = await readInspection(supabase, id);
  if (!inspection.snapshot) throw new Error("Cette fiche n’est pas encore signée");
  if (inspection.pdf_path) return;
  const [photos, signatures, reception] = await Promise.all([
    supabase.from("inspection_photos").select("*").eq("inspection_id", id).order("taken_at"),
    supabase.from("inspection_signatures").select("*").eq("inspection_id", id).order("party"),
    inspection.reception_id ? readInspection(supabase, inspection.reception_id) : null,
  ]);
  if (photos.error || signatures.error)
    throw new Error((photos.error ?? signatures.error)!.message);
  const list = photos.data as Photo[];
  const images = new Map<string, Uint8Array | null>();
  for (let i = 0; i < list.length; i += 6)
    await Promise.all(
      list.slice(i, i + 6).map(async (p) => {
        const bytes =
          (await readBytes(supabase, compactPath(p.path))) ?? (await readBytes(supabase, p.path));
        // Une panne de lecture ne doit pas figer un document incomplet : la génération sera relancée.
        if (!bytes) throw new Error("Une photo n’a pas pu être lue");
        images.set(p.id, bytes);
      }),
    );
  const pdf = await createInspectionPdf({
    inspection,
    context: inspection.snapshot,
    reception,
    photos: list,
    signatures: signatures.data as Signature[],
    image: (p) => images.get(p.id) ?? null,
  });
  const bytes = new Uint8Array(pdf.output("arraybuffer"));
  const hash = sha256(bytes);
  const path = `${inspection.case_id}/${id}/${hash.slice(0, 16)}.pdf`;
  const admin = accountAdmin();
  const uploaded = await admin.storage
    .from(BUCKET)
    .upload(path, bytes, { contentType: "application/pdf" });
  if (uploaded.error) throw new Error(uploaded.error.message);
  const attached = await admin.rpc("attach_inspection_pdf", {
    p_id: id,
    p_path: path,
    p_sha256: hash,
    p_size: bytes.length,
    p_actor: actorId,
  });
  // Déjà déposé par une génération simultanée, ou refusé : ce fichier n’est rattaché à rien.
  if (attached.error || attached.data !== true) await admin.storage.from(BUCKET).remove([path]);
  if (attached.error) throw new Error(attached.error.message);
}

export async function checkIntegrity(supabase: Client, id: string) {
  const inspection = await readInspection(supabase, id);
  const { data: content, error } = await supabase.rpc("check_inspection", { p_id: id });
  if (error) throw new Error(error.message);
  const bytes = inspection.pdf_path ? await readBytes(supabase, inspection.pdf_path) : null;
  return { content: content === true, pdf: bytes ? sha256(bytes) === inspection.pdf_sha256 : null };
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

export async function sendInspectionPdf(
  supabase: Client,
  id: string,
  email: string,
): Promise<{ status: "sent" | "error" | "uncertain"; message: string }> {
  const brevo = brevoConfig();
  if (!brevo)
    return {
      status: "error",
      message:
        "Envoi indisponible : la connexion Brevo est incomplète. Le PDF reste téléchargeable.",
    };
  const inspection = await readInspection(supabase, id);
  if (!inspection.pdf_path || !inspection.snapshot)
    return { status: "error", message: "Le PDF signé n’est pas encore disponible." };
  const bytes = await readBytes(supabase, inspection.pdf_path);
  if (!bytes || sha256(bytes) !== inspection.pdf_sha256)
    return {
      status: "error",
      message: "Le PDF archivé ne correspond pas à son empreinte. Rien n’a été envoyé.",
    };
  if (bytes.length > MAX_ATTACHMENT)
    return {
      status: "error",
      message:
        "Ce PDF est trop lourd pour un e-mail (4 Mo maximum). Téléchargez-le pour le remettre au client.",
    };
  const claim = await supabase.rpc("claim_inspection_email", { p_id: id, p_recipient: email });
  if (claim.error) return { status: "error", message: claim.error.message };
  const finish = async (
    status: "Envoyé" | "Échec" | "Résultat à vérifier",
    providerId = "",
    message = "",
  ) => {
    const { error } = await supabase.rpc("finish_inspection_email", {
      p_email: claim.data,
      p_status: status,
      p_provider_id: providerId,
      p_error: message,
    });
    if (error) console.error("Résultat d’envoi de l’état des lieux non enregistré", error.message);
  };
  const c = inspection.snapshot;
  const label = kindLabels[inspection.kind];
  const ref = reference(inspection.kind, c.case_number, inspection.version);
  const vehicle = `${c.brand} ${c.model} (${c.plate})`;
  const company = c.company?.company_name || "Carrosserie de Vendeville";
  try {
    const response = await fetch(brevoUrl(brevo, "smtp/email"), {
      method: "POST",
      redirect: "manual",
      headers: brevoHeaders(brevo, true),
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        sender: brevoSender(brevo, company),
        replyTo: { email: brevo.senderEmail, name: company },
        to: brevoRecipients(brevo, [{ email: email.trim(), name: c.client_name }]),
        subject: `État des lieux de ${label} · ${c.brand} ${c.model} · ${c.plate}`,
        textContent: `Bonjour ${c.client_name},\n\nVous trouverez en pièce jointe l’état des lieux de ${label} de votre véhicule ${vehicle}, référence ${ref}.\n\nConservez ce document.\n\n${company}`,
        htmlContent: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:28px;color:#17202a"><h1 style="font-size:22px;color:#1264a3">État des lieux de ${label}</h1><p>Bonjour ${escapeHtml(c.client_name)},</p><p>Vous trouverez en pièce jointe l’état des lieux de ${label} de votre véhicule <strong>${escapeHtml(vehicle)}</strong>, référence ${escapeHtml(ref)}.</p><p>Conservez ce document.</p><p>${escapeHtml(company)}</p></div>`,
        attachment: [{ name: `${ref}.pdf`, content: Buffer.from(bytes).toString("base64") }],
        tags: [`etat-des-lieux-${id}`, `envoi-${claim.data}`],
      }),
    });
    if (!response.ok) {
      const body = (await response.text()).slice(0, 300);
      console.error(`Brevo inspection request failed [${response.status}]`);
      await finish("Échec", "", `Brevo (${response.status}) : ${body}`);
      return {
        status: "error",
        message: `L’e-mail n’est pas parti : Brevo a refusé l’envoi (${response.status}).`,
      };
    }
    const result = (await response.json()) as { messageId?: string };
    await finish("Envoyé", result.messageId ?? "");
    return { status: "sent", message: `Document envoyé à ${email.trim()}.` };
  } catch (error) {
    console.error("Résultat Brevo de l’état des lieux incertain", error);
    await finish(
      "Résultat à vérifier",
      "",
      "Coupure ou réponse illisible après la demande d’envoi.",
    );
    return {
      status: "uncertain",
      message: "Résultat à vérifier : la connexion a été interrompue pendant l’envoi.",
    };
  }
}
