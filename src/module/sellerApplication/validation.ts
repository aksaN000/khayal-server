import { z } from "zod";
import { APPLICATION_STATUSES } from "../../types/index.js";

export const applySchema = z.object({
  businessName: z.string({ error: "Enter your studio name" }).trim().min(2, "Enter your studio name").max(80),
  businessDescription: z
    .string({ error: "Write your artist statement" })
    .trim()
    .min(40, "Write at least 40 characters about your work")
    .max(1000, "Keep it under 1000 characters"),
  nidOrDocument: z.url("Upload a photo of your NID or another ID document"),
  authorshipProof: z
    .array(z.url("Each photo needs a valid link"))
    .min(2, "Add at least 2 photos of your work in progress or your studio")
    .max(6, "You can add up to 6 photos"),
  portfolioUrl: z.url("Enter a valid link").nullable().optional().or(z.literal("").transform(() => null)),
});

export const reviewSchema = z
  .object({ decision: z.enum(["approve", "reject"], { error: "Choose approve or reject" }), reason: z.string().trim().max(500).optional() })
  .refine((value) => value.decision === "approve" || (value.reason && value.reason.length >= 5), {
    message: "Tell the applicant why the application was rejected",
    path: ["reason"],
  });

export const listQuery = z.object({
  status: z.enum(APPLICATION_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});
