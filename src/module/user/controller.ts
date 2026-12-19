import type { Request, Response } from "express";
import type { Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { ListingDoc, UserDoc } from "../../types/index.js";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/AppError.js";
import { hasShop, hasStudio, isVerifiedArtist, makesArt, personCard } from "../../utils/artist.js";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { userModel } from "./model.js";
import { blockSet, visibleCity } from "../../utils/privacy.js";
import { messageModel } from "../message/model.js";
import { studioModel } from "../studio/model.js";
import { followModel } from "../follow/model.js";
import { directoryQuery, userListQuery } from "./validation.js";
import { escapeRegex } from "../../utils/escapeRegex.js";
import { realOnly } from "../site/model.js";
import { auditAs } from "../../middleware/audited.js";

const SHOP_ONLY = ["businessName", "businessDescription", "coverImage"] as const;
const ARTIST_ONLY = ["portfolioUrl", "profileCover"] as const;


async function getMe(req: Request, res: Response) {
  const user = await userModel.findById(toObjectId(req.user!.id)!);
  if (!user) throw new AppError(404, "Your account was not found");
  sendResponse(res, { message: "Profile retrieved", data: user });
}

async function updateMe(req: Request, res: Response) {
  const id = toObjectId(req.user!.id)!;
  const current = await userModel.findById(id);
  if (!current) throw new AppError(404, "Your account was not found");
  const changes = { ...req.body };
  if (current.role !== "seller") for (const field of SHOP_ONLY) delete changes[field];
  delete changes.businessName;
  if (changes.businessName === "") changes.businessName = null;
  if (!makesArt({ ...current, makesArt: changes.makesArt ?? current.makesArt })) for (const field of ARTIST_ONLY) delete changes[field];
  // a custom piece is paid like any sale, so only artists approved to sell (under their own name or a studio) can take requests
  if (changes.commissions?.open && !hasShop(current)) throw new AppError(400, "Start selling on Khayal first (under your own name is fine): custom pieces are paid like any other sale");
  const user = await userModel.updateById(id, changes);
  if (!user) throw new AppError(404, "Your account was not found");
  if (user.role === "seller") await userModel.syncSellerSnapshot(user);
  await userModel.syncCommunity(user);
  sendResponse(res, { message: "Your profile was saved", data: user });
}

async function getUsers(req: Request, res: Response) {
  const query = userListQuery.parse(req.query);
  const filter: Filter<UserDoc> = { ...(await realOnly()) };
  if (query.role) filter.role = query.role;
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ name: pattern }, { email: pattern }, { businessName: pattern }];
  }
  const { items, total } = await userModel.findMany(filter, (query.page - 1) * query.limit, query.limit, query.sort);
  sendResponse(res, {
    message: "Users retrieved",
    data: { items, meta: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) } },
  });
}

async function getUser(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid user id");
  const user = await userModel.findById(id);
  if (!user) throw new AppError(404, "User not found");
  const activity = await userModel.activity(id);
  sendResponse(res, { message: "User retrieved", data: { ...user, ...activity } });
}

async function setBan(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid user id");
  if (req.params.id === req.user!.id) throw new AppError(400, "You cannot suspend your own account");
  const user = await userModel.setBanned(id, req.body.isBanned);
  if (user) auditAs(res, user.businessName ?? user.name, `/people/${String(id)}`);
  sendResponse(res, { message: req.body.isBanned ? "The account is suspended and its works are hidden" : "The account is active again", data: user });
}

async function promoteToSeller(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid user id");
  const target = await userModel.findById(id);
  if (target) auditAs(res, target.name, `/people/${String(id)}`);
  if (!target) throw new AppError(404, "User not found");
  if (target.role === "admin") throw new AppError(400, "An admin cannot become an artist account");
  const user = await userModel.updateById(id, { role: "seller", sellerStatus: "approved", artistVerified: true });
  if (user) {
    await userModel.syncSellerSnapshot(user);
    await userModel.syncCommunity(user);
  }
  sendResponse(res, { message: `${target.name} is now a verified artist`, data: user });
}

async function updateSettings(req: Request, res: Response) {
  const id = toObjectId(req.user!.id)!;
  const current = await userModel.findById(id);
  if (!current) throw new AppError(404, "Your account was not found");
  const { notify, ...rest } = req.body as Partial<UserDoc> & { notify?: Record<string, boolean> };
  if (rest.hidden && hasShop(current)) throw new AppError(400, "A studio with an open shop stays visible so collectors can find it");
  if (rest.hidden && current.role === "admin") throw new AppError(400, "Admin accounts are not public profiles");
  const set: Record<string, unknown> = { ...rest };
  for (const [key, value] of Object.entries(notify ?? {})) set[`notify.${key}`] = value;
  const user = await userModel.updateById(id, set as Partial<UserDoc>);
  if (!user) throw new AppError(404, "Your account was not found");
  let removed = 0;
  if (rest.hidden && !current.hidden) removed = await followModel.removeAllFor(id);
  if (rest.hidden !== undefined || rest.showCity !== undefined || rest.reviewsAs !== undefined) await userModel.syncCommunity(user);
  // works carry the seller's city too
  if (rest.showCity !== undefined) await userModel.syncSellerSnapshot(user);
  const fresh = removed ? await userModel.findById(id) : user;
  sendResponse(res, { message: removed ? `Settings saved. ${removed} follow connection${removed === 1 ? " was" : "s were"} removed.` : "Settings saved", data: fresh });
}

async function exportMine(req: Request, res: Response) {
  const data = await userModel.exportFor(toObjectId(req.user!.id)!);
  res.setHeader("Content-Disposition", `attachment; filename="khayal-data-${new Date().toISOString().slice(0, 10)}.json"`);
  sendResponse(res, { message: "Your Khayal data", data });
}

async function erase(req: Request, res: Response) {
  const secret = env.internalSecret();
  if (!secret || req.headers["x-internal-secret"] !== secret) throw new AppError(401, "Not allowed");
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid user id");
  const user = await userModel.findById(id);
  if (!user) throw new AppError(404, "Account not found");
  if (user.role === "admin") throw new AppError(403, "Admin accounts cannot be closed here");
  if (hasShop(user)) throw new AppError(409, "Your shop is still open. Write to us from the Contact page and we will help you close it and look after your works and orders.");
  const owned = await studioModel.ownedBy(id);
  if (owned.length) throw new AppError(409, `You own ${owned.map((s) => s.name).join(" and ")}. Hand the studio over to someone in it, or write to us from the Contact page to close it, then you can close your account.`);
  if (await userModel.openOrderCount(id)) throw new AppError(409, "You have orders in progress. Once they are delivered or cancelled you can close your account.");
  await Promise.all([followModel.removeAllFor(id), messageModel.removeAllFor(id), messageModel.forgetSender(id), studioModel.leaveAll(id), studioModel.removeInvitesOf(id)]);
  const data = await userModel.eraseData(id);
  sendResponse(res, { message: "Your data was removed", data });
}

async function block(req: Request, res: Response) {
  const me = toObjectId(req.user!.id)!;
  const target = toObjectId(req.params.id);
  if (!target) throw new AppError(400, "Invalid user id");
  if (target.equals(me)) throw new AppError(400, "You cannot block yourself");
  const user = await userModel.findById(target);
  if (!user || user.role === "admin") throw new AppError(404, "This person could not be found");
  await userModel.addBlock(me, target);
  await followModel.removeBetween(me, target);
  sendResponse(res, { message: `${user.name} is blocked. They cannot see your profile, follow you or comment on your posts.`, data: { blocked: true } });
}

async function unblock(req: Request, res: Response) {
  const target = toObjectId(req.params.id);
  if (!target) throw new AppError(400, "Invalid user id");
  await userModel.removeBlock(toObjectId(req.user!.id)!, target);
  sendResponse(res, { message: "Unblocked", data: { blocked: false } });
}

async function getBlocked(req: Request, res: Response) {
  const me = await userModel.findById(toObjectId(req.user!.id)!);
  const people = await userModel.cardsByIds(me?.blocked ?? []);
  sendResponse(res, { message: "Blocked accounts", data: people.map((person) => personCard(person)) });
}

async function getDirectory(req: Request, res: Response) {
  const query = directoryQuery.parse(req.query);
  const viewer = toObjectId(req.user?.id);
  const blocks = await blockSet(viewer);
  const { items, total } = await userModel.directory(userModel.directoryFilter(query, blocks), query.sort, (query.page - 1) * query.limit, query.limit);
  const following = new Set((viewer ? await followModel.followingIds(viewer) : []).map(String));
  sendResponse(res, {
    message: "People on Khayal",
    data: {
      items: items.map((user) => ({ ...personCard(user, following), isYou: viewer ? viewer.equals(user._id) : false })),
      meta: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
    },
  });
}

// Works studios credit to this person, newest first.
async function creditedWorks(id: ObjectId) {
  const rows = await getDB()
    .collection<ListingDoc>("listings")
    .find({ "credit.userId": id, status: { $in: ["approved", "sold"] }, customFor: null, "seller.suspended": { $ne: true } }, { projection: { title: 1, images: 1, sellerId: 1, "seller.name": 1, status: 1, kind: 1 } })
    .sort({ createdAt: -1 })
    .limit(12)
    .toArray();
  return rows.map((w) => ({ _id: String(w._id), title: w.title, image: w.images[0]?.thumb ?? w.images[0]?.url ?? null, studioId: String(w.sellerId), studio: w.seller.name, sold: w.status === "sold", print: w.kind === "print" }));
}

async function getPublicProfile(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid user id");
  const user = await userModel.findById(id);
  if (!user || user.isBanned || user.role === "admin") throw new AppError(404, "This person could not be found");
  const viewer = toObjectId(req.user?.id);
  const isYou = viewer ? viewer.equals(id) : false;
  const theyBlockedYou = Boolean(viewer && user.blocked?.some((b) => b.equals(viewer)));
  if (!isYou && (user.hidden || theyBlockedYou)) throw new AppError(404, "This person could not be found");
  const artist = makesArt(user);
  const shop = hasShop(user);
  const following = req.user ? await userModel.isFollowing(toObjectId(req.user.id)!, id) : false;
  const studios = (user.showStudios === false && !isYou ? [] : await studioModel.studiosOf(id))
    .filter((studio) => !studio.isBanned)
    .map((studio) => {
      const owner = Boolean(studio.ownerId?.equals(id));
      const member = studio.members?.find((m) => m.userId.equals(id));
      const role = studio.roles?.find((r) => member?.roleId?.equals(r._id));
      return owner || role?.showOnPage || isYou ? { _id: String(studio._id), name: studio.name, image: studio.image ?? null, roleName: owner ? "Owner" : (role?.name ?? "Member"), owner } : null;
    })
    .filter(Boolean);
  sendResponse(res, {
    message: "Profile retrieved",
    data: {
      _id: String(user._id),
      name: user.name,
      image: user.image ?? null,
      coverImage: artist ? (user.profileCover ?? null) : null,
      bio: user.bio ?? null,
      city: isYou ? (user.city ?? null) : visibleCity(user),
      isArtist: isVerifiedArtist(user),
      makesArt: artist,
      hasShop: shop,
      hasStudio: hasStudio(user),
      noIndex: Boolean(user.noIndex),
      studios,
      businessName: shop ? (user.businessName ?? null) : null,
      portfolioUrl: artist ? (user.portfolioUrl ?? null) : null,
      commissions: shop && user.commissions?.open ? user.commissions : null,
      credits: await creditedWorks(id),
      followerCount: user.followerCount ?? 0,
      followingCount: user.followingCount ?? 0,
      createdAt: user.createdAt,
      following,
      isYou,
      hidden: isYou ? Boolean(user.hidden) : false,
      blockedByYou: viewer && !isYou ? Boolean((await userModel.findById(viewer))?.blocked?.some((b) => b.equals(id))) : false,
      followersPublic: user.followersPublic !== false,
      followingPublic: user.followingPublic !== false,
    },
  });
}

export const userController = {
  getPublicProfile, getDirectory, updateSettings, exportMine, erase, block, unblock, getBlocked, getMe, updateMe, getUsers, getUser, setBan, promoteToSeller };
