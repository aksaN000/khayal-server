import type { Request, Response } from "express";
import type { Filter } from "mongodb";
import type { UserDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { hasShop, isVerifiedArtist, makesArt } from "../../utils/artist.js";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { userModel } from "./model.js";
import { userListQuery } from "./validation.js";

const SHOP_ONLY = ["businessName", "businessDescription"] as const;
const ARTIST_ONLY = ["portfolioUrl", "coverImage"] as const;

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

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
  if (!makesArt({ ...current, makesArt: changes.makesArt ?? current.makesArt })) for (const field of ARTIST_ONLY) delete changes[field];
  const user = await userModel.updateById(id, changes);
  if (!user) throw new AppError(404, "Your account was not found");
  if (user.role === "seller") await userModel.syncSellerSnapshot(user);
  await userModel.syncCommunity(user);
  sendResponse(res, { message: "Your profile was saved", data: user });
}

async function getUsers(req: Request, res: Response) {
  const query = userListQuery.parse(req.query);
  const filter: Filter<UserDoc> = {};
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
  sendResponse(res, { message: req.body.isBanned ? "The account is suspended and its works are hidden" : "The account is active again", data: user });
}

async function promoteToSeller(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid user id");
  const target = await userModel.findById(id);
  if (!target) throw new AppError(404, "User not found");
  if (target.role === "admin") throw new AppError(400, "An admin cannot become an artist account");
  const user = await userModel.updateById(id, { role: "seller", sellerStatus: "approved", artistVerified: true, businessName: target.businessName ?? target.name });
  if (user) {
    await userModel.syncSellerSnapshot(user);
    await userModel.syncCommunity(user);
  }
  sendResponse(res, { message: `${target.name} is now a verified artist`, data: user });
}

async function getPublicProfile(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid user id");
  const user = await userModel.findById(id);
  if (!user || user.isBanned || user.role === "admin") throw new AppError(404, "This person could not be found");
  const artist = makesArt(user);
  const shop = hasShop(user);
  const following = req.user ? await userModel.isFollowing(toObjectId(req.user.id)!, id) : false;
  sendResponse(res, {
    message: "Profile retrieved",
    data: {
      _id: String(user._id),
      name: user.name,
      image: user.image ?? null,
      coverImage: artist ? (user.coverImage ?? null) : null,
      bio: user.bio ?? null,
      city: user.city ?? null,
      isArtist: isVerifiedArtist(user),
      makesArt: artist,
      hasShop: shop,
      businessName: shop ? (user.businessName ?? null) : null,
      portfolioUrl: artist ? (user.portfolioUrl ?? null) : null,
      followerCount: user.followerCount ?? 0,
      followingCount: user.followingCount ?? 0,
      createdAt: user.createdAt,
      following,
    },
  });
}

export const userController = {
  getPublicProfile, getMe, updateMe, getUsers, getUser, setBan, promoteToSeller };
