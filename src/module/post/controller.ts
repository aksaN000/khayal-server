import type { Request, Response } from "express";
import type { ObjectId } from "mongodb";
import type { ListingDoc, PostDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { blockedBetween, blockSet } from "../../utils/privacy.js";
import { toObjectId } from "../../utils/objectId.js";
import { firstLook, rateLimit } from "../../utils/rateLimit.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { followModel } from "../follow/model.js";
import { authorSnapshot, postModel } from "./model.js";
import { personalDiscover } from "./service.js";
import { feedQuerySchema, kindsQuery } from "./validation.js";

async function decorate(rows: PostDoc[], viewer: ObjectId | null) {
  const ids = rows.map((row) => row._id);
  const linked = rows.flatMap((row) => (row.linkedListingId ? [row.linkedListingId] : []));
  const [mine, tops, follows, works] = await Promise.all([
    postModel.appreciatedBy(viewer, "post", ids),
    postModel.topComments(ids, await blockSet(viewer)),
    viewer ? followModel.followingIds(viewer) : [],
    postModel.linkedWorks(linked),
  ]);
  // a linked work is shown as it is now (price, status), and not at all once it is off view
  const current = new Map(works.map((work) => [String(work._id), { title: work.title, price: work.price, image: work.images[0]?.thumb ?? work.images[0]?.url ?? "", status: work.status }]));
  const top = new Map(tops.map((row) => [String(row._id), row.first]));
  const followed = new Set(follows.map(String));
  return rows.map((row) => ({
    ...row,
    linkedListing: row.linkedListingId ? (current.get(String(row.linkedListingId)) ?? null) : null,
    appreciated: mine.has(String(row._id)),
    topComment: top.get(String(row._id)) ?? null,
    followingAuthor: followed.has(String(row.authorId)),
  }));
}

function workItem(work: ListingDoc & { at: Date }, appreciated: boolean) {
  return {
    _id: String(work._id),
    title: work.title,
    image: work.images[0]?.thumb ?? work.images[0]?.url ?? "",
    width: work.images[0]?.width,
    height: work.images[0]?.height,
    price: work.price,
    status: work.status,
    kind: work.kind,
    editionSize: work.editionSize ?? null,
    stock: work.stock ?? 0,
    medium: work.medium,
    size: `${work.widthCm} × ${work.heightCm} cm`,
    widthCm: work.widthCm,
    heightCm: work.heightCm,
    framed: work.framed,
    images: work.images.map((image) => ({ url: image.url, thumb: image.thumb, zoom: image.zoom, width: image.width, height: image.height, alt: image.alt })),
    after: work.original?.artist ?? null,
    seller: { id: String(work.sellerId), name: work.seller.name, businessName: work.seller.businessName, image: work.seller.image },
    appreciationCount: work.appreciationCount ?? 0,
    commentCount: work.commentCount ?? 0,
    appreciated,
    at: work.at,
  };
}

async function createPost(req: Request, res: Response) {
  rateLimit(`post:${req.user!.id}`, 10, 60 * 60 * 1000, "You have shared a lot in the last hour. Please wait a little before posting again.");
  const me = toObjectId(req.user!.id)!;
  const author = await authorSnapshot(me, req.body.postAs);
  if (!author) throw new AppError(403, "Your account cannot post right now");
  if (author.type === "member") {
    throw new AppError(403, "Sharing is for artists and studios. If you make art, switch on \"I make art\" in your profile and you can share too.");
  }
  if (req.body.postAs === "studio" && author.type !== "studio") throw new AppError(403, "Choose the studio you are posting for");
  let linkedListing: PostDoc["linkedListing"] = null;
  const linkedListingId = toObjectId(req.body.linkedListingId);
  if (linkedListingId) {
    const work = await postModel.findOwnListing(linkedListingId, me);
    if (!work) throw new AppError(400, "You can only link one of your own live works");
    linkedListing = { title: work.title, price: work.price, image: work.images[0]?.thumb ?? work.images[0]?.url ?? "", status: work.status };
  }
  const now = new Date();
  const data = await postModel.insert({
    authorId: me,
    author,
    postedAs: author.type === "studio" ? "studio" : "self",
    postedBy: req.user!.actingFor ? { id: toObjectId(req.user!.actingFor.personId)!, name: req.user!.actingFor.personName } : null,
    kind: req.body.kind,
    customKind: req.body.kind === "other" ? req.body.customKind : null,
    caption: req.body.caption,
    images: req.body.images,
    linkedListingId: linkedListing ? linkedListingId : null,
    linkedListing,
    appreciationCount: 0,
    commentCount: 0,
    views: 0,
    pinned: false,
    editedAt: null,
    isHidden: false,
    hiddenReason: null,
    createdAt: now,
    updatedAt: now,
  });
  sendResponse(res, { statusCode: 201, message: "Shared with your followers", data });
}

async function loadOwn(req: Request) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid post id");
  const post = await postModel.findById(id);
  if (!post) throw new AppError(404, "This post could not be found");
  const isAdmin = req.user!.role === "admin";
  if (!isAdmin && !post.authorId.equals(req.user!.id)) throw new AppError(403, "You can only change your own posts");
  return { id, post, isAdmin };
}

async function updatePost(req: Request, res: Response) {
  const { id, isAdmin } = await loadOwn(req);
  if (isAdmin) throw new AppError(403, "Admins can hide posts but not edit them");
  const changes: Partial<PostDoc> = { editedAt: new Date() };
  changes.caption = req.body.caption;
  const [data] = await decorate([(await postModel.update(id, changes))!], toObjectId(req.user!.id));
  sendResponse(res, { message: "Post updated", data });
}

async function pinPost(req: Request, res: Response) {
  const { id, post, isAdmin } = await loadOwn(req);
  if (isAdmin) throw new AppError(403, "Only the author can pin a post");
  const pinned = req.body.pinned !== false;
  const data = await postModel.pin(post.authorId, id, pinned);
  sendResponse(res, { message: pinned ? "Pinned to the top of your profile" : "Unpinned", data });
}

async function deletePost(req: Request, res: Response) {
  const { id } = await loadOwn(req);
  await postModel.remove(id);
  sendResponse(res, { message: "The post was deleted" });
}

async function getPost(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid post id");
  const post = await postModel.findById(id);
  const canSeeHidden = req.user && (req.user.role === "admin" || post?.authorId.equals(req.user.id));
  if (!post || ((post.isHidden || post.authorBanned || post.authorHidden) && !canSeeHidden)) throw new AppError(404, "This post could not be found");
  if (req.user && (await blockedBetween(toObjectId(req.user.id)!, post.authorId))) throw new AppError(404, "This post could not be found");
  // one view per reader per half hour, the same rule as works, so reloading does not inflate the count
  if ((!req.user || !post.authorId.equals(req.user.id)) && firstLook(`post-view:${req.user?.id ?? req.ip}:${String(id)}`)) {
    await postModel.addView(id);
    post.views = (post.views ?? 0) + 1;
  }
  const [data] = await decorate([post], toObjectId(req.user?.id));
  sendResponse(res, { message: "Post retrieved", data });
}

async function getFeed(req: Request, res: Response) {
  const query = feedQuerySchema.parse(req.query);
  const viewer = toObjectId(req.user?.id);

  const blocks = await blockSet(viewer);
  if (query.author) {
    const author = toObjectId(query.author)!;
    const empty = { items: [], meta: { page: 1, limit: query.limit, total: 0, totalPages: 1 } };
    if (blocks.some((id) => id.equals(author))) return sendResponse(res, { message: "Posts retrieved", data: empty });
    const owner = viewer ? viewer.equals(author) : false;
    const [rows, total] = await postModel.byAuthor(author, (query.page - 1) * query.limit, query.limit, { kind: query.kind, custom: query.custom, from: query.from, as: query.as }, owner);
    const items = (await decorate(rows, viewer)).map((post) => ({ type: "post" as const, at: post.createdAt, post }));
    sendResponse(res, { message: "Posts retrieved", data: { items, meta: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) } } });
    return;
  }

  if (query.tab === "discover" || !viewer) {
    const personal = viewer ? await personalDiscover(viewer, query.page, query.limit, { kind: query.kind, custom: query.custom, from: query.from, exclude: blocks }) : null;
    if (personal) {
      const posts = await decorate(personal.rows.map((row) => row.post), viewer);
      const items = posts.map((post, i) => ({ type: "post" as const, at: post.createdAt, post, reason: personal.rows[i].reason }));
      sendResponse(res, { message: "Discover, for you", data: { items, nextPage: personal.hasMore ? query.page + 1 : null, personal: true } });
      return;
    }
    const rows = await postModel.popular((query.page - 1) * query.limit, query.limit + 1, { kind: query.kind, custom: query.custom, from: query.from, exclude: blocks });
    const items = (await decorate(rows.slice(0, query.limit), viewer)).map((post) => ({ type: "post" as const, at: post.createdAt, post }));
    sendResponse(res, { message: "Discover", data: { items, nextPage: rows.length > query.limit ? query.page + 1 : null } });
    return;
  }

  const followed = await followModel.followingIds(viewer);
  const filtered = Boolean(query.kind || query.custom || query.from);
  const [rows, works] = await Promise.all([
    postModel.postsBefore([...followed, viewer], query.before, query.limit + 1, { kind: query.kind, custom: query.custom, from: query.from }),
    filtered ? Promise.resolve([]) : postModel.worksBefore(followed, query.before, query.limit + 1),
  ]);
  const [posts, workLikes] = await Promise.all([decorate(rows, viewer), postModel.appreciatedBy(viewer, "listing", works.map((work) => work._id))]);
  const merged = [
    ...posts.map((post) => ({ type: "post" as const, at: post.createdAt, post })),
    ...works.map((work) => ({ type: "work" as const, at: work.at, work: workItem(work, workLikes.has(String(work._id))) })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  const items = merged.slice(0, query.limit);
  const hasMore = merged.length > query.limit;
  sendResponse(res, {
    message: "Your feed",
    data: { items, followingCount: followed.length, nextBefore: hasMore ? items.at(-1)!.at : null },
  });
}

async function getAboutWork(req: Request, res: Response) {
  const listingId = toObjectId(req.params.listingId);
  if (!listingId) throw new AppError(400, "Invalid work");
  const viewer = toObjectId(req.user?.id);
  const rows = await postModel.aboutWork(listingId, await blockSet(viewer));
  sendResponse(res, { message: "Posts about this work", data: await decorate(rows, viewer) });
}

async function getKinds(req: Request, res: Response) {
  const { q } = kindsQuery.parse(req.query);
  sendResponse(res, { message: q ? "Matching kinds" : "Popular kinds", data: await postModel.customKinds(q, 8) });
}

export const postController = { getAboutWork, getKinds, createPost, updatePost, pinPost, deletePost, getPost, getFeed };
