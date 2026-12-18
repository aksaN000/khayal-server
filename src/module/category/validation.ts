import { z } from "zod";

export const createCategorySchema = z.object({
  name: z.string({ error: "Enter a category name" }).trim().min(2, "The name must be at least 2 characters").max(50, "The name is too long"),
  description: z.string().trim().max(300, "Keep the description under 300 characters").default(""),
  image: z.url("Add an image link or upload an image"),
  isActive: z.boolean().default(true),
});

export const updateCategorySchema = createCategorySchema.partial().refine((value) => Object.keys(value).length > 0, "Nothing to update");
