import { z } from "zod";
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
  })
  .refine((value) => Object.keys(value).length > 0, "Nothing to update");

export const userListQuery = z.object({
  search: z.string().trim().max(80).optional(),
  role: z.enum(ROLES).optional(),
  sort: z.enum(["newest", "oldest", "name"]).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

export const banSchema = z.object({ isBanned: z.boolean({ error: "Say whether the account is suspended" }) });
