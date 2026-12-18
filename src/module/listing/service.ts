import type { ObjectId } from "mongodb";
import { AppError } from "../../utils/AppError.js";
import { slugify } from "../../utils/slugify.js";
import { categoryModel } from "../category/model.js";

type Resolved = { categoryId: ObjectId; category: { name: string; slug: string }; categoryPending: boolean };

function cleanName(name: string) {
  const text = name.replace(/\s+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function slugVariants(slug: string) {
  return [...new Set([slug, slug.replace(/s$/, ""), `${slug}s`])];
}

export async function resolveCategory(input: { categoryId?: ObjectId | null; newCategory?: string }, sellerId: ObjectId, cover: string): Promise<Resolved> {
  if (input.categoryId) {
    const category = await categoryModel.findById(input.categoryId);
    if (!category) throw new AppError(400, "Choose a category from the list");
    if (!category.isActive && !category.suggestedBy) throw new AppError(400, "This category is closed for new works. Please choose another.");
    return { categoryId: category._id, category: { name: category.name, slug: category.slug }, categoryPending: !category.isActive };
  }

  const name = cleanName(input.newCategory ?? "");
  const slug = slugify(name);
  if (!slug) throw new AppError(400, "Use letters or numbers in the category name");

  const existing = await categoryModel.findBySlugs(slugVariants(slug));
  if (existing) {
    if (!existing.isActive && !existing.suggestedBy) throw new AppError(400, `"${existing.name}" is closed for new works. Please choose another category.`);
    return { categoryId: existing._id, category: { name: existing.name, slug: existing.slug }, categoryPending: !existing.isActive };
  }

  const now = new Date();
  const created = await categoryModel.create({
    name,
    slug,
    description: "",
    image: cover,
    isActive: false,
    suggestedBy: sellerId,
    createdAt: now,
    updatedAt: now,
  });
  return { categoryId: created._id, category: { name, slug }, categoryPending: true };
}
