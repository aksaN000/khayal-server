import { z } from "zod";

export const subscribeSchema = z.object({
  email: z.email({ error: "Please enter a valid email address" }).trim().toLowerCase().max(200),
});

export const subscriberListSchema = z.object({
  search: z.string().trim().max(100).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1).catch(1),
  limit: z.coerce.number().int().min(1).max(100).default(25).catch(25),
});
