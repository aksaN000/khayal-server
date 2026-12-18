import { z } from "zod";
import { APPLICATION_STATUSES, APPLICATION_TYPES } from "../../types/index.js";

export const applySchema = z
  .object({
    type: z.enum(APPLICATION_TYPES, { error: "Choose verification or a shop" }).default("shop"),
    sellAs: z.enum(["self", "studio"]).default("studio"),
    businessName: z.string().trim().min(2, "Enter your studio name").max(80, "Keep the studio name under 80 characters").optional(),
    businessDescription: z
      .string({ error: "Write your artist statement" })
      .trim()
      .min(40, "Write at least 40 characters about your work")
      .max(1000, "Keep it under 1000 characters"),
    nidOrDocument: z.url("Upload a photo of your NID or another ID document").optional(),
    authorshipProof: z
      .array(z.url("Each photo needs a valid link"))
      .max(6, "You can add up to 6 photos")
      .default([]),
    portfolioUrl: z.url("Enter a valid link").nullable().optional().or(z.literal("").transform(() => null)),
  })
  .refine((value) => value.type === "verify" || value.sellAs === "self" || Boolean(value.businessName), { message: "Enter your studio name", path: ["businessName"] });

export const reviewSchema = z
  .object({ decision: z.enum(["approve", "reject"], { error: "Choose approve or reject" }), reason: z.string().trim().max(500).optional() })
  .refine((value) => value.decision === "approve" || (value.reason && value.reason.length >= 5), {
    message: "Tell the applicant why the application was rejected",
    path: ["reason"],
  });

export const listQuery = z.object({
  status: z.enum(APPLICATION_STATUSES).optional(),
  type: z.enum(APPLICATION_TYPES).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});
