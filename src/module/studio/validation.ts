import { z } from "zod";
import { COMMENTS_FROM, STUDIO_PERMISSIONS } from "../../types/index.js";

const id = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
const text = (max: number) => z.string().trim().max(max).nullable().optional();

export const profileSchema = z
  .object({
    name: z.string().trim().min(2, "The studio name needs at least 2 characters").max(80).optional(),
    description: text(1000),
    city: text(60),
    image: z.url("Add a valid image link").nullable().optional(),
    coverImage: z.url("Add a valid image link").nullable().optional(),
    messagesFrom: z.enum(COMMENTS_FROM, { error: "Choose who can message the studio" }).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "Nothing to update");

const permissions = z.array(z.enum(STUDIO_PERMISSIONS)).max(STUDIO_PERMISSIONS.length).transform((list) => [...new Set(list)]);

export const roleSchema = z.object({
  name: z.string().trim().min(2, "Give the role a name").max(40),
  permissions: permissions.default([]),
  showOnPage: z.boolean().default(true),
});

export const roleUpdateSchema = z
  .object({ name: z.string().trim().min(2).max(40).optional(), permissions: permissions.optional(), showOnPage: z.boolean().optional() })
  .refine((value) => Object.keys(value).length > 0, "Nothing to update");

export const inviteSchema = z.object({ userId: id, roleId: id.nullable().default(null) });
export const memberRoleSchema = z.object({ roleId: id.nullable() });
export const transferSchema = z.object({ userId: id });
