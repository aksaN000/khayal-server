import { z } from "zod";
import { paletteSchema } from "../listing/validation.js";

export const chatSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "model"]),
        text: z.string().trim().min(1).max(2000),
      }),
    )
    .min(1, "Ask Rubai something")
    .max(20)
    .refine((messages) => messages.at(-1)?.role === "user", "The last message must be yours")
    .refine((messages) => (messages.at(-1)?.text.length ?? 0) <= 600, "Keep your message under 600 characters"),
  contextId: z.string().regex(/^[a-f\d]{24}$/i).nullable().optional(),
});

export const describeSchema = z.object({
  imageUrls: z
    .array(z.url({ protocol: /^https$/, error: "Each photo needs a valid link" }))
    .min(1, "Add a photo of the work first")
    .max(3, "Rubai can look at up to 3 photos"),
  language: z.enum(["en", "bn"]).default("en"),
  notes: z.string().trim().max(1500, "Keep your notes under 1500 characters").default(""),
  facts: z
    .object({
      title: z.string().trim().max(100),
      kind: z.enum(["original", "print"]),
      editionSize: z.number().int().positive().max(500).nullable(),
      medium: z.string().trim().max(80),
      widthCm: z.number().positive().max(1000).nullable(),
      heightCm: z.number().positive().max(1000).nullable(),
      year: z.number().int().min(1500).max(3000).nullable(),
      framed: z.boolean(),
      category: z.string().trim().max(60),
    })
    .partial()
    .default({}),
});

export const altSchema = z.object({
  imageUrl: z.url({ protocol: /^https$/, error: "Add a photo first" }),
  language: z.enum(["en", "bn"]).default("en"),
});

// a small copy of the visitor's photo, made in the browser; it is read once and never stored
export const photoSchema = z.object({
  image: z.object({
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp"], { error: "Use a JPEG, PNG or WebP photo" }),
    data: z.string().min(100).max(170_000, "The photo is too large").regex(/^[A-Za-z0-9+/]+=*$/, "The photo could not be read"),
  }),
  palette: paletteSchema.default([]),
});
