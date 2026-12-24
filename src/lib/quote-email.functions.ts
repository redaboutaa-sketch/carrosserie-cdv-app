import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/require-staff";
import { sendQuoteEmailForId } from "@/lib/quote-email.server";

export const sendQuoteEmail = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) => z.object({ quoteId: z.uuid() }).parse(input))
  .handler(async ({ data, context }) => sendQuoteEmailForId(context.supabase, data.quoteId));
