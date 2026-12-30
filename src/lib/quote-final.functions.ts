import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/require-staff";
import { finalizeQuote } from "@/lib/quote-final.server";

export const finalizeQuoteDocument = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((input) => z.object({ quoteId: z.uuid(), key: z.string().regex(/^[0-9a-f]{32}$/) }).parse(input))
  .handler(async ({ data, context }) => finalizeQuote(context.supabase, context.userId, data.quoteId, data.key));
