import { z } from "zod";
import { COLOURS } from "../../utils/colour.js";
import { CONDITIONS, LISTING_KINDS, LISTING_STATUSES } from "../../types/index.js";

export const CATEGORY_NAME = /^[\p{L}\p{N}][\p{L}\p{N} &,'-]*$/u;
const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Choose a valid category");
const year = new Date().getFullYear();

const imageSchema = z.object({
  url: z.url("Each image needs a valid link"),
  thumb: z.url().optional(),
  zoom: z.url().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  alt: z.string().trim().max(200).optional(),
});

const originalSchema = z.object({
  artist: z.string().trim().min(2, "Name the artist of the original").max(100),
  title: z.string().trim().min(1, "Give the title of the original").max(160),
  date: z.string().trim().max(60).default(""),
  medium: z.string().trim().max(120).default(""),
  holder: z.string().trim().max(120).default(""),
  sourceUrl: z.url("Add a link to where the original is held").or(z.literal("")).default(""),
  license: z.string().trim().max(60).default(""),
});

// the main colours of a photo, read in the browser
export const paletteSchema = z.array(z.object({ hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/), share: z.number().min(0).max(1) })).max(8);

const listingFields = {
  title: z.string({ error: "Give the work a title" }).trim().min(3, "The title must be at least 3 characters").max(100, "The title is too long"),
  description: z
    .string({ error: "Describe the work" })
    .trim()
    .min(20, "Describe the work in at least 20 characters")
    .max(3000, "Keep the description under 3000 characters"),
  images: z.array(imageSchema).min(1, "Add at least one photo of the work").max(8, "You can add up to 8 photos"),
  // read from the first photo in the browser
  palette: paletteSchema.nullable(),
  price: z.number({ error: "Enter a price" }).int("Use a whole number of taka").min(100, "The price must be at least 100 taka").max(10_000_000, "The price is too high"),
  categoryId: objectId,
  newCategory: z
    .string()
    .trim()
    .min(3, "The category name must be at least 3 characters")
    .max(40, "Keep the category name under 40 characters")
    .regex(CATEGORY_NAME, "Use letters, numbers, spaces and & , ' - in the category name"),
  condition: z.enum(CONDITIONS, { error: "Choose the condition of the work" }),
  location: z.string({ error: "Enter where the work is" }).trim().min(2, "Enter where the work is").max(60),
  kind: z.enum(LISTING_KINDS),
  medium: z.string({ error: "Enter the medium" }).trim().min(2, "Enter the medium, for example acrylic on canvas").max(80),
  widthCm: z.number({ error: "Enter the width" }).positive("Width must be more than 0").max(1000, "Width is too large"),
  heightCm: z.number({ error: "Enter the height" }).positive("Height must be more than 0").max(1000, "Height is too large"),
  depthCm: z.number().positive().max(500).nullable(),
  year: z.number().int().min(1500, "Enter a real year").max(year, "The year cannot be in the future").nullable(),
  framed: z.boolean(),
  editionSize: z.number({ error: "Enter how many prints are in the edition" }).int("Use a whole number").min(2, "An edition has at least 2 prints").max(500, "Keep the edition to 500 prints or fewer").nullable(),
  original: originalSchema.nullable(),
  deliveryFee: z.number().int().min(0).max(5000, "Delivery fee is too high"),
  credit: z
    .object({
      userId: z.string().regex(/^[a-f\d]{24}$/i, "Choose someone from the team").nullable(),
      name: z.string().trim().max(80, "Keep the name under 80 characters").default(""),
    })
    .nullable(),
};

export const createListingSchema = z.object({
  ...listingFields,
  categoryId: listingFields.categoryId.optional(),
  newCategory: listingFields.newCategory.optional(),
  kind: listingFields.kind.default("original"),
  depthCm: listingFields.depthCm.default(null),
  year: listingFields.year.default(null),
  framed: listingFields.framed.default(false),
  editionSize: listingFields.editionSize.default(null),
  original: listingFields.original.default(null),
  deliveryFee: listingFields.deliveryFee.default(150),
  credit: listingFields.credit.default(null),
  palette: listingFields.palette.default(null),
}).refine((value) => Boolean(value.categoryId) !== Boolean(value.newCategory), {
  message: "Choose a category, or suggest a new one",
  path: ["categoryId"],
});

export const updateListingSchema = z
  .object(listingFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to update")
  .refine((value) => !(value.categoryId && value.newCategory), { message: "Choose a category, or suggest a new one, not both", path: ["categoryId"] });

export const reviewListingSchema = z
  .object({
    decision: z.enum(["approve", "reject"], { error: "Choose approve or reject" }),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((value) => value.decision === "approve" || (value.reason && value.reason.length >= 5), {
    message: "Tell the artist why the work was rejected",
    path: ["reason"],
  });

export const featureListingSchema = z.object({ isFeatured: z.boolean({ error: "Say whether the work is featured" }) });

export const SORTS = ["newest", "price-asc", "price-desc", "popular"] as const;

export const listQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  category: z.string().trim().max(60).optional(),
  seller: z.string().regex(/^[a-f\d]{24}$/i, "Invalid studio").optional(),
  exclude: z.string().regex(/^[a-f\d]{24}$/i, "Invalid listing").optional(),
  kind: z.enum(LISTING_KINDS).optional(),
  condition: z.enum(CONDITIONS).optional(),
  location: z.string().trim().max(60).optional(),
  medium: z.string().trim().max(60).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  featured: z.enum(["true", "false"]).optional(),
  includeSold: z.enum(["true", "false"]).optional(),
  status: z.enum(LISTING_STATUSES).optional(),
  colour: z.enum(COLOURS).optional(),
  sort: z.enum(SORTS).default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(12),
});

export type ListQuery = z.infer<typeof listQuerySchema>;
