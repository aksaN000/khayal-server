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

const id = z.string().regex(/^[a-f\d]{24}$/i, "Choose a category");

// A finished custom piece offered in a conversation.
export const offerSchema = z.object({
  title: z.string({ error: "Give the piece a title" }).trim().min(3, "The title must be at least 3 characters").max(100),
  description: z.string().trim().max(1000, "Keep the note under 1000 characters").default(""),
  price: z.number({ error: "Enter the agreed price" }).int().min(100, "The price must be at least 100 taka").max(10_000_000),
  deliveryFee: z.number().int().min(0).max(5000).default(150),
  images: z.array(photo).min(1, "Add at least one photo of the finished piece").max(6),
  medium: z.string({ error: "Enter the medium" }).trim().min(2, "Enter the medium").max(80),
  widthCm: z.number({ error: "Enter the width" }).positive().max(1000),
  heightCm: z.number({ error: "Enter the height" }).positive().max(1000),
  framed: z.boolean().default(false),
  categoryId: id,
  clientId: z.string().trim().min(8).max(64),
});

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
  // an open thread the person is not looking at (a hidden tab) does not count as read
  seen: z
    .enum(["0", "1"])
    .default("1")
    .catch("1")
    .transform((value) => value === "1"),
});
