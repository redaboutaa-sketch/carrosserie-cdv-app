import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/require-staff";
import { taskStatuses, readyEmailSubject, readyEmailText } from "@/lib/workshop";
import { sendReadyEmailForCase } from "@/lib/ready-email.server";

const inputSchema = z.object({
  taskId: z.uuid(),
  input: z.object({
    status: z.enum(taskStatuses),
    part: z.string().max(500),
    delivery_date: z.union([z.literal(""), z.iso.date()]),
    notes: z.string().max(3000),
    block_reason: z.string().max(500).optional(),
  }),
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

export const updateTaskStatus = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) => inputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: caseId, error: actionError } = await context.supabase.rpc("case_action", {
      p_action: "task_status",
      p_id: data.taskId,
      p_data: data.input,
    });
    if (actionError) throw new Error(actionError.message);
    return sendReadyEmailForCase(context.supabase, caseId);
  });

/** Fin d’une intervention : mêmes suites que le changement de statut (e-mail « prêt » après la dernière). */
export const finishTask = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) => z.object({ taskId: z.uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: caseId, error } = await context.supabase.rpc("task_action", { p_id: data.taskId, p_action: "finish" });
    if (error) throw new Error(error.message);
    return sendReadyEmailForCase(context.supabase, caseId);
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
