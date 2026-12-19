import { z } from "zod";
import { MESSAGE_REACTIONS } from "../../types/index.js";

// photos come from Khayal's own uploads, never from anywhere on the web
const photo = z.object({ url: z.url().regex(/^https:\/\/i\.ibb\.co\//, "Upload the photo first"), thumb: z.url().regex(/^https:\/\/i\.ibb\.co\//) });

export const sendSchema = z
  .object({
    text: z.string().trim().max(2000, "Keep a message under 2000 characters").default(""),
    clientId: z.string().trim().min(8).max(64),
    workId: z
      .string()
      .regex(/^[a-f\d]{24}$/i, "Invalid work")
      .optional(),
    images: z.array(photo).max(4, "Send up to 4 photos at a time").default([]),
    replyTo: z.number().int().min(1).optional(),
    commission: z.boolean().optional(),
  })
  .refine((value) => value.text.length > 0 || value.workId || value.images.length > 0, "Write a message first");

export const editSchema = z.object({ text: z.string().trim().min(1, "Write something").max(2000, "Keep a message under 2000 characters") });
export const reactSchema = z.object({ emoji: z.enum(MESSAGE_REACTIONS).nullable() });
export const stateSchema = z
  .object({ pinned: z.boolean(), muted: z.boolean(), archived: z.boolean() })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to change");

export const pageQuery = z.object({
  since: z.coerce.date().optional().catch(undefined),
  after: z.coerce.number().int().min(0).optional().catch(undefined),
  before: z.coerce.number().int().min(1).optional().catch(undefined),
});
