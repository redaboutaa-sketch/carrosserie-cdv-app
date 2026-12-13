import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const inputSchema = z.object({
  query: z.string().max(200),
  status: z.string().max(50),
  category: z.string().max(50),
  technician: z.union([z.literal(""), z.uuid()]),
  date: z.union([z.literal(""), z.iso.date()]),
  page: z.number().int().min(1).max(100000),
  pageSize: z.number().int().min(1).max(50),
});

export const searchWorkshopCases = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => inputSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc("search_cases", {
      p_query: data.query,
      p_status: data.status,
      p_category: data.category,
      ...(data.technician ? { p_technician: data.technician } : {}),
      ...(data.date ? { p_date: data.date } : {}),
      p_page: data.page,
      p_page_size: data.pageSize,
    });
    if (error) throw new Error(error.message);
    return result;
  });
