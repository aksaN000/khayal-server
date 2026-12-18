import { z } from "zod";

export const paymentListSchema = z.object({
  status: z.enum(["pending", "paid", "failed", "refunded"]).optional().catch(undefined),
  method: z.enum(["stripe", "sslcommerz"]).optional().catch(undefined),
  search: z.string().trim().max(100).optional().catch(undefined),
  as: z.enum(["buyer", "seller"]).default("buyer").catch("buyer"),
  page: z.coerce.number().int().min(1).default(1).catch(1),
  limit: z.coerce.number().int().min(1).max(50).default(10).catch(10),
});
