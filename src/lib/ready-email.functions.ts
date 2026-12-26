import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/require-staff";
import { priorities, readyEmailSubject, readyEmailText } from "@/lib/workshop";
import { sendReadyEmailForCase } from "@/lib/ready-email.server";

const checkSchema = z.object({
  caseId: z.uuid(),
  ok: z.boolean(),
  notes: z.string().max(2000),
  files: z.array(z.string().max(200)).max(10),
  reopen: z.array(z.uuid()).max(50),
  create: z
    .object({ title: z.string().trim().min(1).max(200), category: z.string().max(60), assignee_id: z.union([z.literal(""), z.uuid()]), planned_minutes: z.string().max(5), priority: z.enum(priorities) })
    .nullable(),
  participation: z.string().max(500).default(""),
  checks: z.array(z.object({ label: z.string().min(1).max(200), result: z.enum(["conforme", "non_conforme", "non_applicable"]) })).max(60).default([]),
});
const previewSchema = z.object({
  case_id: z.uuid(),
  recipient: z.string(),
  client_name: z.string(),
  plate: z.string(),
  brand: z.string(),
  model: z.string(),
  returned_at: z.string().nullable(),
  status: z.string(),
});

/** Contrôle qualité. Seul un contrôle conforme prévient le client ; la base garantit un e-mail au plus par dossier. */
export const checkQuality = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) => checkSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("quality_check", {
      p_case: data.caseId,
      p_ok: data.ok,
      p_notes: data.notes,
      p_files: data.files,
      p_rework: { reopen: data.reopen, participation: data.participation, checks: data.checks, ...(data.create ? { create: data.create } : {}) },
    });
    if (error) throw new Error(error.message);
    if (!data.ok) return null;
    try {
      return await sendReadyEmailForCase(context.supabase, data.caseId);
    } catch (cause) {
      // Le contrôle est enregistré : l’accueil peut encore envoyer l’e-mail depuis le dossier.
      console.error("E-mail « véhicule prêt » non préparé", cause instanceof Error ? cause.message : cause);
      return { caseId: data.caseId, emailStatus: "error", message: "La notification client n’a pas pu être préparée." };
    }
  });

export const sendReadyEmail = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) => z.object({ caseId: z.uuid() }).parse(input))
  .handler(async ({ data, context }) => sendReadyEmailForCase(context.supabase, data.caseId, true));

export const previewReadyEmail = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) => z.object({ caseId: z.uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: preview, error } = await context.supabase.rpc("ready_email_preview", {
      p_case: data.caseId,
    });
    if (error) throw new Error(error.message);
    const row = previewSchema.parse(preview);
    const vehicle = row;
    return {
      caseId: row.case_id,
      recipient: row.recipient,
      subject: readyEmailSubject(vehicle, Boolean(row.returned_at)),
      text: readyEmailText(vehicle, Boolean(row.returned_at)),
      returned: Boolean(row.returned_at),
      status: row.status,
    };
  });
