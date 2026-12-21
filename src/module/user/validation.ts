import { z } from "zod";
import { COMMENTS_FROM, NOTIFY_PREFS } from "../../types/index.js";
import { ROLES } from "../../types/index.js";

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(60).optional(),
    image: z.url("Add a valid photo link").nullable().optional(),
    phone: z
      .string()
      .trim()
      .regex(/^(\+?880|0)1[3-9]\d{8}$/, "Enter a Bangladeshi mobile number, like 01712345678")
      .nullable()
      .optional()
      .or(z.literal("").transform(() => null)),
    address: optionalText(200),
    city: optionalText(60),
    bio: optionalText(600),
    businessName: optionalText(80),
    makesArt: z.boolean().optional(),
    businessDescription: optionalText(1000),
    portfolioUrl: z.url("Add a valid link").nullable().optional().or(z.literal("").transform(() => null)),
    coverImage: z.url().nullable().optional(),
    profileCover: z.url().nullable().optional(),
    commissions: z.object({ open: z.boolean(), note: z.string().trim().max(300, "Keep the note under 300 characters").default("") }).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Nothing to update");

export const userListQuery = z.object({
  search: z.string().trim().max(80).optional(),
  role: z.enum(ROLES).optional(),
  group: z.enum(["explorer", "artist", "shop", "studio", "admin"]).optional().catch(undefined),
  sort: z.enum(["newest", "oldest", "name", "name-desc"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

export const banSchema = z.object({ isBanned: z.boolean({ error: "Say whether the account is suspended" }) });

export const verifySchema = z
  .object({ verified: z.boolean({ error: "Say whether they are a verified artist" }), reason: z.string().trim().max(300).optional() })
  .refine((value) => value.verified || (value.reason?.length ?? 0) >= 10, { message: "Say why the tick is removed, in at least 10 characters", path: ["reason"] });

export const closeShopSchema = z.object({ reason: z.string({ error: "Say why the shop is closed" }).trim().min(10, "Say why the shop is closed, in at least 10 characters").max(300) });

export const directoryQuery = z.object({
  q: z.string().trim().max(60).optional().catch(undefined),
  type: z.enum(["artists", "studios", "everyone"]).default("artists").catch("artists"),
  verified: z
    .enum(["1", "true"])
    .optional()
    .transform((value) => Boolean(value))
    .catch(false),
  sort: z.enum(["followers", "newest", "name"]).default("followers").catch("followers"),
  page: z.coerce.number().int().min(1).max(100).default(1).catch(1),
  limit: z.coerce.number().int().min(1).max(48).default(24).catch(24),
});

export const settingsSchema = z
  .object({
    hidden: z.boolean().optional(),
    followersPublic: z.boolean().optional(),
    followingPublic: z.boolean().optional(),
    commentsFrom: z.enum(COMMENTS_FROM, { error: "Choose who can comment" }).optional(),
    messagesFrom: z.enum(COMMENTS_FROM, { error: "Choose who can message you" }).optional(),
    showCity: z.boolean().optional(),
    readReceipts: z.boolean().optional(),
    reviewsAs: z.enum(["name", "city"], { error: "Choose how your reviews are signed" }).optional(),
    invitesFrom: z.enum(COMMENTS_FROM, { error: "Choose who can invite you to a studio" }).optional(),
    showStudios: z.boolean().optional(),
    noIndex: z.boolean().optional(),
    personalize: z.boolean().optional(),
    notify: z.partialRecord(z.enum(NOTIFY_PREFS), z.boolean()).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "Nothing to update");
