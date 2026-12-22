import type { ObjectId } from "mongodb";
import type { UserDoc } from "../../types/index.js";
import { toObjectId } from "../../utils/objectId.js";
import { listingModel } from "./model.js";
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
    if (!existing.isActive && !existing.suggestedBy) throw new AppError(400, `“${existing.name}” is closed for new works. Please choose another category.`);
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

export type CustomPiece = {
  title: string;
  description: string;
  price: number;
  deliveryFee: number;
  images: { url: string; thumb: string }[];
  medium: string;
  widthCm: number;
  heightCm: number;
  framed: boolean;
  categoryId: string;
};

// A finished custom piece, offered to the one person it was made for. It is never listed or reviewed publicly:
// only that person and the artist's side can open it, and it is collected through the normal checkout.
export async function createCustomPiece(seller: UserDoc, buyerId: ObjectId, conversationId: ObjectId, piece: CustomPiece, maker: { id: ObjectId; name: string } | null) {
  const category = await resolveCategory({ categoryId: toObjectId(piece.categoryId) }, seller._id, piece.images[0].thumb);
  const now = new Date();
  return listingModel.insert({
    ...piece,
    ...category,
    description: piece.description || `Made for one person, after a conversation on Khayal. ${piece.medium}, ${piece.widthCm} x ${piece.heightCm} cm.`,
    sellerId: seller._id,
    seller: { id: seller._id, name: seller.businessName ?? seller.name, image: seller.image ?? null, businessName: seller.businessName ?? null, city: seller.city ?? null },
    condition: "new",
    location: seller.city ?? "Dhaka",
    kind: "original",
    year: now.getFullYear(),
    depthCm: null,
    editionSize: null,
    original: null,
    credit: maker ? { userId: maker.id, name: maker.name } : null,
    status: "reserved",
    customFor: buyerId,
    conversationId,
    isFeatured: false,
    views: 0,
    rejectionReason: null,
    stock: 1,
    holds: [],
    createdAt: now,
    updatedAt: now,
  });
}
