import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { taskStatuses } from "@/lib/workshop";
import { sendReadyEmailForCase } from "@/lib/ready-email.server";

const inputSchema = z.object({
  taskId: z.uuid(),
  input: z.object({
    status: z.enum(taskStatuses),
    part: z.string().max(500),
    delivery_date: z.union([z.literal(""), z.iso.date()]),
    notes: z.string().max(3000),
  }),
});

export const updateTaskStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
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

export const sendReadyEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ caseId: z.uuid() }).parse(input))
  .handler(async ({ data, context }) => sendReadyEmailForCase(context.supabase, data.caseId));
