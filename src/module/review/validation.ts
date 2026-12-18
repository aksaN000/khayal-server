import { z } from "zod";

export const createReviewSchema = z.object({
  orderId: z.string({ error: "Choose the order you are reviewing" }).regex(/^[a-f\d]{24}$/i, "Choose the order you are reviewing"),
  rating: z.number({ error: "Choose a rating" }).int().min(1, "Choose 1 to 5 stars").max(5, "Choose 1 to 5 stars"),
  comment: z.string({ error: "Write a few words" }).trim().min(10, "Write at least 10 characters").max(1000, "Keep the review under 1000 characters"),
});

export const visibilitySchema = z.object({
  isHidden: z.boolean({ error: "Say whether the review is hidden" }),
  reason: z.string().trim().max(300).optional(),
});

export const reviewListSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5).optional().catch(undefined),
  visibility: z.enum(["all", "visible", "hidden"]).default("all").catch("all"),
  search: z.string().trim().max(100).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1).catch(1),
  limit: z.coerce.number().int().min(1).max(50).default(10).catch(10),
});
