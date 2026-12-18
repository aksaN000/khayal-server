import { z } from "zod";

export const sendSchema = z
  .object({
    text: z.string().trim().max(2000, "Keep a message under 2000 characters").default(""),
    clientId: z.string().trim().min(8).max(64),
    workId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, "Invalid work")
      .optional(),
  })
  .refine((value) => value.text.length > 0 || value.workId, "Write a message first");

export const pageQuery = z.object({
  after: z.coerce.number().int().min(0).optional().catch(undefined),
  before: z.coerce.number().int().min(1).optional().catch(undefined),
});
