import type { Document, Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { CategoryDoc, ListingDoc } from "../../types/index.js";
import { escapeRegex } from "../../utils/escapeRegex.js";
import { isLive } from "../site/model.js";

export const VECTOR_INDEX = "listing_vectors";
export const EMBED_DIMS = 768;

// bump when what goes into a work's fingerprint changes, so every work is embedded again
export const EMBED_VERSION = `gemini-embedding-2/${EMBED_DIMS}/image+words`;

const listings = () => getDB().collection<ListingDoc & { embedding?: number[]; embeddingModel?: string }>("listings");

const PUBLIC: Document = {
  title: 1,
  status: 1,
  price: 1,
  deliveryFee: 1,
  images: { $slice: 1 },
  "category.name": 1,
  "category.slug": 1,
  "seller.name": 1,
  "seller.businessName": 1,
  "seller.id": 1,
  location: 1,
  kind: 1,
  editionSize: 1,
  stock: 1,
  medium: 1,
  widthCm: 1,
  heightCm: 1,
  framed: 1,
  condition: 1,
  "original.artist": 1,
  "original.date": 1,
  views: 1,
  colours: 1,
};

const DETAIL: Document = Object.fromEntries(Object.entries(PUBLIC).filter(([key]) => !key.startsWith("original.")));

export type SearchInput = {
  text?: string;
  vector?: number[];
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  framed?: boolean;
  colour?: string;
  kind?: "original" | "print";
  location?: string;
  minWidthCm?: number;
  maxWidthCm?: number;
  maxHeightCm?: number;
  excludeId?: ObjectId;
  limit: number;
};


function baseFilter(input: SearchInput): Filter<ListingDoc> {
  // custom pieces belong to one person and never turn up in search
  const filter: Filter<ListingDoc> = { status: "approved", customFor: null, "seller.suspended": { $ne: true } };
  if (input.category) filter["category.slug"] = input.category;
  if (input.minPrice || input.maxPrice) filter.price = { ...(input.minPrice ? { $gte: input.minPrice } : {}), ...(input.maxPrice ? { $lte: input.maxPrice } : {}) };
  if (typeof input.framed === "boolean") filter.framed = input.framed;
  if (input.kind) filter.kind = input.kind;
  if (input.location) filter.location = new RegExp(escapeRegex(input.location), "i");
  if (input.minWidthCm || input.maxWidthCm) filter.widthCm = { ...(input.minWidthCm ? { $gte: input.minWidthCm } : {}), ...(input.maxWidthCm ? { $lte: input.maxWidthCm } : {}) };
  if (input.maxHeightCm) filter.heightCm = { $lte: input.maxHeightCm };
  if (input.excludeId) filter._id = { $ne: input.excludeId };
  if (input.colour) filter.colours = input.colour;
  return filter;
}

async function search(input: SearchInput) {
  const filter = baseFilter(input);
  if (input.vector) {
    const vectorFilter: Document = { status: "approved" };
    if (input.category) vectorFilter["category.slug"] = input.category;
    if (input.minPrice || input.maxPrice) vectorFilter.price = { ...(input.minPrice ? { $gte: input.minPrice } : {}), ...(input.maxPrice ? { $lte: input.maxPrice } : {}) };
    if (typeof input.framed === "boolean") vectorFilter.framed = input.framed;
    if (input.kind) vectorFilter.kind = input.kind;
    if (input.colour) vectorFilter.colours = input.colour;
    // Live mode hides every sample work, so they are left out before the nearest works are chosen, not after
    if (await isLive()) vectorFilter.seed = { $ne: true };
    try {
      const rows = await listings()
        .aggregate([
          { $vectorSearch: { index: VECTOR_INDEX, path: "embedding", queryVector: input.vector, numCandidates: Math.max(120, input.limit * 15), limit: input.limit * 4, filter: vectorFilter } },
          { $match: filter },
          { $limit: input.limit },
          { $project: { ...PUBLIC, images: { $slice: ["$images", 1] }, score: { $meta: "vectorSearchScore" } } },
        ])
        .toArray();
      if (rows.length > 0 || !input.text) return rows;
    } catch (error) {
      console.warn("Vector search unavailable, using text search:", (error as Error).message.slice(0, 160));
    }
  }
  if (input.text) {
    const words = input.text.split(/\s+/).filter((word) => word.length > 2).slice(0, 6).map((word) => new RegExp(escapeRegex(word), "i"));
    if (words.length) {
      const textFilter = { ...filter, $or: words.flatMap((word) => [{ title: word }, { description: word }, { medium: word }, { "original.artist": word }, { "original.note.text": word }, { "category.name": word }]) } as Filter<ListingDoc>;
      const rows = await listings().find(textFilter, { projection: PUBLIC }).sort({ views: -1 }).limit(input.limit).toArray();
      if (rows.length > 0) return rows;
    }
  }
  return listings().find(filter, { projection: PUBLIC }).sort({ views: -1 }).limit(input.limit).toArray();
}

function findPublic(ids: ObjectId[]) {
  return listings()
    .find({ _id: { $in: ids }, status: { $in: ["approved", "sold"] }, customFor: null, "seller.suspended": { $ne: true } }, { projection: PUBLIC })
    .toArray();
}

function findDetail(id: ObjectId) {
  return listings().findOne(
    { _id: id, status: { $in: ["approved", "sold"] }, customFor: null, "seller.suspended": { $ne: true } },
    { projection: { ...DETAIL, status: 1, description: 1, original: 1, year: 1, depthCm: 1, embedding: 1 } },
  );
}

function listCategories() {
  return getDB()
    .collection<CategoryDoc>("categories")
    .find({ isActive: true }, { projection: { name: 1, slug: 1 } })
    .sort({ name: 1 })
    .toArray();
}

function needsEmbedding(limit: number) {
  return listings()
    .find({ status: { $in: ["approved", "sold"] }, customFor: null, "seller.suspended": { $ne: true }, $or: [{ embedding: { $exists: false } }, { embeddingModel: { $ne: EMBED_VERSION } }] }, { projection: { images: { $slice: 1 }, title: 1 } })
    .limit(limit)
    .toArray();
}

// The words that describe a work for its fingerprint: title, artist, medium and the museum's note.
async function embeddingText(id: ObjectId) {
  const work = await listings().findOne({ _id: id }, { projection: { title: 1, medium: 1, "category.name": 1, "original.artist": 1, "original.note.text": 1 } });
  if (!work) return { text: "", hasNote: false };
  const note = work.original?.note?.text ?? "";
  const text = [work.title, work.original?.artist && `by ${work.original.artist}`, work.medium, work.category?.name, note].filter(Boolean).join(". ");
  return { text, hasNote: Boolean(note) };
}

function saveEmbedding(id: ObjectId, embedding: number[]) {
  return listings().updateOne({ _id: id }, { $set: { embedding, embeddingModel: EMBED_VERSION } });
}

// the fields vector search can narrow by before it picks the nearest works
const VECTOR_DEFINITION = {
  fields: [
    { type: "vector", path: "embedding", numDimensions: EMBED_DIMS, similarity: "cosine" },
    ...["status", "price", "category.slug", "framed", "kind", "colours", "seed"].map((path) => ({ type: "filter", path })),
  ],
};

// creates the index, or brings an older one up to the current definition (Atlas keeps serving the old one while it rebuilds)
async function ensureVectorIndex() {
  const collection = listings();
  const [existing] = (await collection.listSearchIndexes(VECTOR_INDEX).toArray()) as { status?: string; latestDefinition?: { fields?: { path: string }[] } }[];
  if (!existing) {
    await collection.createSearchIndex({ name: VECTOR_INDEX, type: "vectorSearch", definition: VECTOR_DEFINITION });
    return "BUILDING";
  }
  const paths = new Set((existing.latestDefinition?.fields ?? []).map((field) => field.path));
  if (VECTOR_DEFINITION.fields.some((field) => !paths.has(field.path))) {
    await collection.updateSearchIndex(VECTOR_INDEX, VECTOR_DEFINITION);
    return "UPDATING";
  }
  return String(existing.status ?? "READY");
}

export const rubaiModel = { search, findPublic, findDetail, listCategories, needsEmbedding, saveEmbedding, ensureVectorIndex, embeddingText };
