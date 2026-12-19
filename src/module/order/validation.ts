import { z } from "zod";
import { ORDER_STATUSES, PAYMENT_METHODS, PAYMENT_STATUSES } from "../../types/index.js";

const objectId = (message: string) => z.string({ error: message }).regex(/^[a-f\d]{24}$/i, message);
const webLink = z.url({ protocol: /^https?$/, error: "Use an uploaded photo or an http(s) link" });

export const shippingAddressSchema = z.object({
  name: z.string({ error: "Enter the name of the person receiving the work" }).trim().min(2, "Enter the receiver's name").max(80),
  phone: z
    .string({ error: "Enter a phone number for the courier" })
    .trim()
    .regex(/^(\+?88)?01[3-9]\d{8}$/, "Enter a Bangladeshi mobile number, like 01712345678"),
  address: z.string({ error: "Enter the delivery address" }).trim().min(8, "Enter the full delivery address").max(200, "The address is too long"),
  city: z.string({ error: "Enter the city" }).trim().min(2, "Enter the city").max(60),
});

export const checkoutSchema = z.object({
  listingId: objectId("Choose a work to buy"),
  method: z.enum(PAYMENT_METHODS, { error: "Choose how you want to pay" }),
  shippingAddress: shippingAddressSchema,
});

export const confirmSchema = z.object({ sessionId: z.string({ error: "The checkout session is missing" }).min(10).max(300) });

export const shipSchema = z.object({
  courier: z.string({ error: "Name the courier" }).trim().min(2, "Name the courier, for example Pathao or RedX").max(60),
  trackingNote: z.string().trim().max(200, "Keep the tracking note under 200 characters").default(""),
  // the buyer sees how the work was packed before it left
  parcelPhotos: z.array(webLink).min(1, "Add a photo of the packed parcel").max(3, "You can add up to 3 photos"),
});

export const problemSchema = z.object({
  reason: z.string({ error: "Describe the problem" }).trim().min(15, "Describe the problem in at least 15 characters").max(1000),
  photos: z.array(webLink).min(1, "Add at least one photo of the problem").max(5, "You can add up to 5 photos"),
});

export const replySchema = z.object({ reply: z.string({ error: "Write your reply" }).trim().min(5, "Write at least 5 characters").max(1000) });

export const decideSchema = z
  .object({
    outcome: z.enum(["full", "partial", "none"], { error: "Choose full, partial or no refund" }),
    amount: z.number().int().positive().optional(),
    note: z.string({ error: "Explain the decision" }).trim().min(10, "Explain the decision in at least 10 characters").max(500),
  })
  .refine((value) => value.outcome !== "partial" || Boolean(value.amount), { message: "Enter the amount to refund", path: ["amount"] });

export const refundSchema = z.object({
  amount: z.number().int().positive().optional(),
  note: z.string({ error: "Give a reason for the refund" }).trim().min(10, "Give a reason in at least 10 characters").max(500),
});

export const orderListSchema = z.object({
  status: z.enum(ORDER_STATUSES).optional().catch(undefined),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional().catch(undefined),
  problem: z.enum(["open"]).optional().catch(undefined),
  search: z.string().trim().max(100).optional().catch(undefined),
  from: z.coerce.date().optional().catch(undefined),
  to: z.coerce.date().optional().catch(undefined),
  sort: z.enum(["newest", "oldest", "amount-desc", "amount-asc"]).default("newest").catch("newest"),
  page: z.coerce.number().int().min(1).default(1).catch(1),
  limit: z.coerce.number().int().min(1).max(50).default(10).catch(10),
});

export type OrderListQuery = z.infer<typeof orderListSchema>;
