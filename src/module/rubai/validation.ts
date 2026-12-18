import { z } from "zod";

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
  imageUrl: z.url({ protocol: /^https$/, error: "Add a photo of the work first" }),
  language: z.enum(["en", "bn"]).default("en"),
  title: z.string().trim().max(100).optional(),
  medium: z.string().trim().max(80).optional(),
});
