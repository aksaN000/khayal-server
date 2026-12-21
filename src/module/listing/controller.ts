import type { Request, Response } from "express";
import { isDemo, sampleOnly } from "../../utils/demo.js";
import type { Filter, ObjectId, Sort } from "mongodb";
import type { ListingDoc, UserDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { toObjectId } from "../../utils/objectId.js";
import { rateLimit } from "../../utils/rateLimit.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { categoryModel } from "../category/model.js";
import { listingModel } from "./model.js";
import { followModel } from "../follow/model.js";
import { notificationModel } from "../notification/model.js";
import { rubaiModel } from "../rubai/model.js";
import { embedListing } from "../rubai/service.js";
import { resolveCategory } from "./service.js";
import { type ListQuery, listQuerySchema } from "./validation.js";
import { escapeRegex } from "../../utils/escapeRegex.js";
import { getDB } from "../../config/db.js";
import { accessOf, can } from "../../utils/studio.js";
import { featuredFilter, featuredNowOf, realOnly } from "../site/model.js";
import { coloursOf } from "../../utils/colour.js";
import { visibleCity } from "../../utils/privacy.js";
import { settledPage } from "../../utils/paging.js";
import { auditAs } from "../../middleware/audited.js";

const CONTENT_FIELDS = [
  "title",
  "description",
  "images",
  "categoryId",
  "newCategory",
  "kind",
  "medium",
  "widthCm",
  "heightCm",
  "depthCm",
  "year",
  "framed",
  "editionSize",
  "original",
] as const;


const SORT_MAP: Record<ListQuery["sort"], Sort> = {
  newest: { createdAt: -1, _id: -1 },
  "price-asc": { price: 1, _id: 1 },
  "price-desc": { price: -1, _id: -1 },
  popular: { views: -1, _id: -1 },
};

async function buildFilter(query: ListQuery, base: Filter<ListingDoc>) {
  const filter: Filter<ListingDoc> = { ...base };
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ title: pattern }, { description: pattern }, { medium: pattern }, { "original.artist": pattern }, { "seller.name": pattern }];
  }
  if (query.category) {
    const category = await listingModel.findCategoryBySlug(query.category);
    if (!category) return null;
    filter.categoryId = category._id;
  }
  if (query.kind) filter.kind = query.kind;
  if (query.seller) filter.sellerId = toObjectId(query.seller)!;
  if (query.exclude) filter._id = { $ne: toObjectId(query.exclude)! };
  if (query.condition) filter.condition = query.condition;
  if (query.location) filter.location = new RegExp(escapeRegex(query.location), "i");
  if (query.medium) filter.medium = new RegExp(escapeRegex(query.medium), "i");
  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    filter.price = {
      ...(query.minPrice !== undefined ? { $gte: query.minPrice } : {}),
      ...(query.maxPrice !== undefined ? { $lte: query.maxPrice } : {}),
    };
  }
  if (query.featured === "true") Object.assign(filter, await featuredFilter());
  if (query.colour) filter.colours = query.colour;
  return filter;
}

// settle: admin lists step back to the last page when the one asked for has emptied; public browsing pages never move
async function paginate(res: Response, query: ListQuery, base: Filter<ListingDoc>, message: string, settle = false) {
  const filter = await buildFilter(query, base);
  const run = (skip: number, limit: number) => (filter ? listingModel.findMany(filter, SORT_MAP[query.sort], skip, limit) : Promise.resolve({ items: [], total: 0 }));
  // each work says whether it is featured right now (a one-week feature ends on its own)
  const now = await featuredNowOf();
  const marked = <T extends ListingDoc>(items: T[]) => items.map((work) => ({ ...work, featuredNow: now(work) }));
  if (settle) {
    const page = await settledPage(query.page, query.limit, run);
    return sendResponse(res, { message, data: { ...page, items: marked(page.items) } });
  }
  const { items, total } = await run((query.page - 1) * query.limit, query.limit);
  sendResponse(res, {
    message,
    data: { items: marked(items), meta: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) } },
  });
}

async function getListings(req: Request, res: Response) {
  const query = listQuerySchema.parse(req.query);
  const status =
    query.status === "sold" ? "sold" : query.includeSold === "true" ? { $in: ["approved", "sold"] as ListingDoc["status"][] } : "approved";
  await paginate(res, query, { status, "seller.suspended": { $ne: true }, customFor: null } as Filter<ListingDoc>, "Listings retrieved");
}

async function getSpectrum(_req: Request, res: Response) {
  const items = await listingModel.findSpectrum({ status: "approved", "seller.suspended": { $ne: true }, customFor: null, "palette.0": { $exists: true } } as Filter<ListingDoc>);
  const data = items.map((work) => ({ _id: work._id, title: work.title, image: work.images[0]?.url ?? null, palette: work.palette ?? [], colours: work.colours ?? [], by: work.seller?.businessName || work.seller?.name || null }));
  sendResponse(res, { message: "Colour field retrieved", data });
}

const PUBLIC_WORK = { status: "approved", "seller.suspended": { $ne: true }, customFor: null } as Filter<ListingDoc>;

// kinds and conditions across the whole collection, and how many works each category holds under the other filters in use
async function getFacets(req: Request, res: Response) {
  const { category: _category, ...query } = listQuerySchema.parse(req.query);
  const filter = await buildFilter(query, PUBLIC_WORK);
  const [choices, categories] = await Promise.all([listingModel.findFacets(PUBLIC_WORK), filter ? listingModel.countByCategory(filter) : {}]);
  sendResponse(res, { message: "Filter choices retrieved", data: { ...choices, categories } });
}

// "Trending now": the works looked at most in the last seven days (empty when nothing was viewed this week)
async function getTrending(req: Request, res: Response) {
  const limit = Math.min(24, Math.max(1, Number(req.query.limit) || 8));
  sendResponse(res, { message: "Trending this week", data: await listingModel.findTrending(PUBLIC_WORK, limit) });
}

// The team's pick for seven days while it is still on view; otherwise the most viewed featured work, then the newest.
async function getWorkOfTheWeek(_req: Request, res: Response) {
  const pick = await listingModel.weekPick();
  const chosen = pick ? (await listingModel.findMany({ ...PUBLIC_WORK, _id: pick }, { _id: 1 }, 0, 1)).items[0] : undefined;
  const work =
    chosen ??
    (await listingModel.findMany({ ...PUBLIC_WORK, ...(await featuredFilter()) } as Filter<ListingDoc>, SORT_MAP.popular, 0, 1)).items[0] ??
    (await listingModel.findMany(PUBLIC_WORK, SORT_MAP.newest, 0, 1)).items[0] ??
    null;
  sendResponse(res, { message: "Work of the week", data: work ? { work, chosen: Boolean(chosen) } : null });
}

async function setWorkOfTheWeek(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid listing id");
  const listing = await listingModel.findById(id);
  if (!listing) throw new AppError(404, "This work could not be found");
  auditAs(res, listing.title, `/listings/${String(id)}`);
  if (listing.status !== "approved" || listing.customFor) throw new AppError(409, "Only a live work on public view can be the work of the week");
  await listingModel.setWeekPick(id);
  // the work of the week is shown among the featured works too
  const data = await listingModel.update(id, { isFeatured: true, featuredAt: new Date() });
  sendResponse(res, { message: "This is now the work of the week", data });
}

async function getMyListings(req: Request, res: Response) {
  const query = listQuerySchema.parse(req.query);
  const base: Filter<ListingDoc> = { sellerId: toObjectId(req.user!.id)! };
  if (query.status) base.status = query.status;
  await paginate(res, query, base, "Your listings retrieved");
}

async function getAllForAdmin(req: Request, res: Response) {
  const query = listQuerySchema.parse(req.query);
  await paginate(res, query, { ...(query.status ? { status: query.status } : {}), ...(await realOnly()) }, "All listings retrieved", true);
}

async function getSimilar(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid listing id");
  const work = await rubaiModel.findDetail(id);
  if (!work) throw new AppError(404, "This work could not be found");
  // a few spare, so the page can leave out works already shown from the same studio and still fill a row
  const limit = 8;
  const rows = work.embedding
    ? await rubaiModel.search({ vector: work.embedding, excludeId: id, limit })
    : await rubaiModel.search({ category: work.category?.slug, excludeId: id, limit });
  const items = await listingModel.findByIds(rows.map((row) => row._id));
  sendResponse(res, { message: "Similar works retrieved", data: { items, basis: work.embedding ? "look" : "category" } });
}

async function getCredits(_req: Request, res: Response) {
  const data = await listingModel.findCredits();
  sendResponse(res, { message: "Image credits retrieved", data });
}

// Someone on the seller's side: the artist, or a studio member whose role covers works.
async function sellsFor(req: Request, sellerId: ObjectId) {
  if (!req.user) return false;
  const studio = await getDB().collection<UserDoc>("user").findOne({ _id: sellerId, kind: "studio" });
  return Boolean(studio && can(accessOf(studio, req.user.actingFor?.personId ?? req.user.id), "works"));
}

async function getListing(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid listing id");
  const listing = await listingModel.findById(id);
  if (!listing) throw new AppError(404, "This work could not be found");

  const isOwner = req.user?.id === String(listing.sellerId) || (await sellsFor(req, listing.sellerId));
  const isAdmin = req.user?.role === "admin";
  const madeForYou = Boolean(listing.customFor && req.user && listing.customFor.equals(req.user.id));
  // a custom piece is only ever seen by the person it was made for and the artist's side
  const isPublic = ["approved", "sold"].includes(listing.status) && !listing.seller.suspended && !listing.customFor;
  if (!isPublic && !isOwner && !isAdmin && !madeForYou) throw new AppError(404, "This work could not be found");
  const madeFor = listing.customFor ? await getDB().collection<UserDoc>("user").findOne({ _id: listing.customFor }, { projection: { name: 1 } }) : null;

  sendResponse(res, {
    message: "Listing retrieved",
    data: { ...listing, sampleOnly: !(req.user && isDemo(req.user)) && (await sampleOnly(listing.sellerId)), madeFor: madeFor ? { _id: String(madeFor._id), name: madeFor.name, you: madeForYou } : null },
  });
}

async function recordView(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid listing id");
  rateLimit(`view:${req.ip}:${String(id)}`, 1, 30 * 60 * 1000, "Already counted");
  const listing = await listingModel.findById(id);
  // the seller's own looks do not count, and neither do those of a studio's own team
  if (listing && ["approved", "sold"].includes(listing.status) && String(listing.sellerId) !== req.user?.id && !(await sellsFor(req, listing.sellerId))) await listingModel.incrementViews(id);
  sendResponse(res, { message: "Thanks for looking" });
}

// A studio credits one of its own people by account, or names someone who is not on Khayal.
async function creditFor(input: { userId: string | null; name: string } | null, sellerId: ObjectId) {
  if (!input) return null;
  if (!input.userId) {
    if (input.name.length < 2) throw new AppError(400, "Name the artist who made the work");
    return { userId: null, name: input.name };
  }
  const studio = await getDB().collection<UserDoc>("user").findOne({ _id: sellerId, kind: "studio" });
  const personId = toObjectId(input.userId)!;
  if (!studio || !accessOf(studio, personId)) throw new AppError(400, "Only people in the studio can be credited by name here; for anyone else, type their name");
  const person = await getDB().collection<UserDoc>("user").findOne({ _id: personId }, { projection: { name: 1 } });
  if (!person) throw new AppError(400, "That person could not be found");
  return { userId: personId, name: person.name };
}

async function createListing(req: Request, res: Response) {
  const sellerId = toObjectId(req.user!.id)!;
  const seller = await listingModel.findSeller(sellerId);
  if (!seller) throw new AppError(404, "Your account was not found");
  if (req.body.kind === "print" && !req.body.editionSize) throw new AppError(400, "Give the size of the print edition, like 25");

  const { newCategory, categoryId: _categoryId, ...fields } = req.body;
  const resolved = await resolveCategory({ categoryId: toObjectId(req.body.categoryId), newCategory }, sellerId, req.body.images[0].thumb);
  const now = new Date();
  const data = await listingModel.insert({
    ...fields,
    ...resolved,
    credit: await creditFor(req.body.credit, sellerId),
    colours: coloursOf(req.body.palette),
    sellerId,
    seller: {
      id: sellerId,
      name: seller.businessName ?? seller.name,
      image: seller.image ?? null,
      businessName: seller.businessName ?? null,
      city: visibleCity(seller),
    },
    status: "pending",
    isFeatured: false,
    views: 0,
    rejectionReason: null,
    editionSize: req.body.kind === "print" ? req.body.editionSize : null,
    stock: req.body.kind === "print" ? req.body.editionSize : 1,
    holds: [],
    createdAt: now,
    updatedAt: now,
  });
  sendResponse(res, {
    statusCode: 201,
    message: resolved.categoryPending ? `Your work was sent for review with the new category "${resolved.category.name}"` : "Your work was sent for review",
    data,
  });
}

async function updateListing(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid listing id");
  const listing = await listingModel.findById(id);
  if (!listing || String(listing.sellerId) !== req.user!.id) throw new AppError(404, "This work could not be found");
  if (listing.status === "sold") throw new AppError(409, listing.kind === "print" ? "A fully collected edition cannot be edited" : "A collected work cannot be edited");
  const reserved = listing.status === "reserved";
  if (await listingModel.hasActiveHold(id)) throw new AppError(409, "A buyer is paying for this work right now. Try again in a few minutes.");

  const { newCategory, categoryId, ...fields } = req.body;
  const changes: Partial<ListingDoc> = { ...fields };
  if ("credit" in req.body) changes.credit = await creditFor(req.body.credit, listing.sellerId);
  if ("palette" in req.body) changes.colours = coloursOf(req.body.palette);
  const kind = req.body.kind ?? listing.kind;
  if ("kind" in req.body || "editionSize" in req.body) {
    const collected = listing.kind === "print" && listing.editionSize ? listing.editionSize - listing.stock : 0;
    if (kind !== listing.kind && collected > 0) throw new AppError(409, `${collected} prints are already collected, so this edition cannot become an original`);
    if (kind === "original") Object.assign(changes, { editionSize: null, stock: listing.kind === "original" ? listing.stock : 1 });
    else {
      const size = req.body.editionSize ?? listing.editionSize;
      if (!size) throw new AppError(400, "Give the size of the print edition, like 25");
      if (size < collected) throw new AppError(400, `${collected} prints are already collected, so the edition cannot be smaller than that`);
      Object.assign(changes, { editionSize: size, stock: size - collected });
      // closing the edition at the number already collected makes it sold out
      if (size === collected && collected > 0) Object.assign(changes, { status: "sold", isFeatured: false });
    }
  }
  if (categoryId || newCategory) {
    const cover = req.body.images?.[0]?.thumb ?? listing.images[0]?.thumb ?? "";
    Object.assign(changes, await resolveCategory({ categoryId: toObjectId(categoryId), newCategory }, listing.sellerId, cover));
  }

  // crediting one of the studio's own people needs no review; a typed name is new public text, so it does
  const typedCredit = Boolean(req.body.credit && !req.body.credit.userId);
  const contentChanged = CONTENT_FIELDS.some((field) => field in req.body) || typedCredit;
  let message = "Your changes were saved";
  // a custom piece stays reserved for its person; it is never listed, so it needs no review.
  // A rejected work goes back for review after any edit, since the fix asked for may be the price or condition.
  if ((contentChanged || listing.status === "rejected") && listing.status !== "pending" && !reserved && changes.status !== "sold") {
    changes.status = "pending";
    changes.isFeatured = false;
    changes.rejectionReason = null;
    message = "Your changes were saved and the work was sent for review again";
  }

  const data = await listingModel.update(id, changes);
  sendResponse(res, { message, data });
}

async function deleteListing(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid listing id");
  const listing = await listingModel.findById(id);
  const isAdmin = req.user!.role === "admin";
  if (!listing || (!isAdmin && String(listing.sellerId) !== req.user!.id)) throw new AppError(404, "This work could not be found");
  if (await listingModel.hasActiveHold(id)) throw new AppError(409, "A buyer is paying for this work right now. Try again in a few minutes.");
  await listingModel.remove(id);
  sendResponse(res, { message: "The listing was deleted. Order history is kept." });
}

async function reviewListing(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid listing id");
  const listing = await listingModel.findById(id);
  if (!listing) throw new AppError(404, "This work could not be found");
  auditAs(res, listing.title, `/listings/${String(id)}`);
  if (listing.status === "sold") throw new AppError(409, "A sold work cannot be reviewed again");
  if (listing.customFor) throw new AppError(409, "A custom piece is kept for one person and is not reviewed for the public");

  const approve = req.body.decision === "approve";
  const data = await listingModel.update(id, {
    status: approve ? "approved" : "rejected",
    rejectionReason: approve ? null : req.body.reason,
    ...(approve ? { approvedAt: listing.approvedAt ?? new Date() } : { isFeatured: false }),
  });
  await notificationModel.notify(
    listing.sellerId,
    approve ? "listing_approved" : "listing_rejected",
    approve ? `"${listing.title}" is now live on Khayal.` : `"${listing.title}" needs changes: ${req.body.reason}`,
    approve ? `/listings/${String(id)}` : `/dashboard/seller/listings?status=rejected`,
  );
  if (approve && !listing.approvedAt) {
    const followers = await followModel.followerIds(listing.sellerId, 1000);
    await notificationModel.notifyMany(
      followers.map((row) => row.followerId),
      "new_work",
      `New from ${listing.seller.businessName ?? listing.seller.name}: "${listing.title}".`,
      `/listings/${String(id)}`,
    );
  }
  if (approve) {
    const image = listing.images[0];
    await embedListing(listing._id, image?.thumb ?? image?.url ?? "").catch(() => null);
  }
  if (approve && listing.categoryPending) {
    await categoryModel.update(listing.categoryId, { isActive: true });
    await categoryModel.clearPending(listing.categoryId);
  }
  sendResponse(res, { message: approve ? "The work is now live" : "The work was rejected and the artist was told why", data });
}

async function featureListing(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid listing id");
  const listing = await listingModel.findById(id);
  if (!listing) throw new AppError(404, "This work could not be found");
  auditAs(res, listing.title, `/listings/${String(id)}`);
  if (req.body.isFeatured && listing.status !== "approved") throw new AppError(409, "Only live works can be featured");
  const data = await listingModel.update(id, req.body.isFeatured ? { isFeatured: true, featuredAt: new Date() } : { isFeatured: false });
  if (!req.body.isFeatured) await listingModel.clearWeekPick(id);
  sendResponse(res, { message: req.body.isFeatured ? "The work is now featured" : "The work is no longer featured", data });
}

export const listingController = { recordView,
  getListings,
  getMyListings,
  getAllForAdmin,
  getListing,
  getCredits,
  getSimilar,
  getSpectrum,
  getFacets,
  getWorkOfTheWeek,
  getTrending,
  setWorkOfTheWeek,
  createListing,
  updateListing,
  deleteListing,
  reviewListing,
  featureListing,
};
