import { z } from "zod";
import { POST_KINDS } from "../../types/index.js";

const image = z.object({
  url: z.url({ protocol: /^https?$/, error: "Each photo needs a valid link" }),
  thumb: z.url().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  label: z.string().trim().max(60, "Keep photo labels short").optional(),
  alt: z.string().trim().max(200).optional(),
});

export const createPostSchema = z
  .object({
    kind: z.enum(POST_KINDS, { error: "Choose what you are sharing" }).default("thought"),
    caption: z.string({ error: "Write a few words" }).trim().min(2, "Write a few words").max(1000, "Keep the caption under 1000 characters"),
    images: z.array(image).max(6, "You can add up to 6 photos").default([]),
    linkedListingId: z.string().regex(/^[a-f\d]{24}$/i, "Choose one of your works").nullable().optional(),
    postAs: z.enum(["self", "studio"]).default("self"),
  })
  .refine((value) => value.images.length > 0 || value.caption.length >= 10, {
    message: "A post without photos needs at least 10 characters",
    path: ["caption"],
  });

export const updatePostSchema = z
  .object({
    caption: z.string({ error: "Write a few words" }).trim().min(2, "Write a few words").max(1000, "Keep the caption under 1000 characters"),
  });

export const feedQuerySchema = z.object({
  tab: z.enum(["following", "discover"]).default("discover").catch("discover"),
  before: z.coerce.date().optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(50).default(1).catch(1),
  author: z.string().regex(/^[a-f\d]{24}$/i).optional().catch(undefined),
  kind: z.enum(POST_KINDS).optional().catch(undefined),
  from: z.enum(["artist", "studio"]).optional().catch(undefined),
  as: z.enum(["self", "studio"]).optional().catch(undefined),
  limit: z.coerce.number().int().min(1).max(30).default(10).catch(10),
});
