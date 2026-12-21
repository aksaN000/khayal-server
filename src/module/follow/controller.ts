import type { Request, Response } from "express";
import { AppError } from "../../utils/AppError.js";
import { personCard } from "../../utils/artist.js";
import { blockedBetween, blockSet } from "../../utils/privacy.js";
import { toObjectId } from "../../utils/objectId.js";
import { rateLimit } from "../../utils/rateLimit.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { notificationModel } from "../notification/model.js";
import { followModel } from "./model.js";
import { suggestFor } from "./service.js";

async function target(req: Request) {
  const id = toObjectId(req.params.userId);
  if (!id) throw new AppError(400, "Invalid user id");
  if (id.equals(req.user!.id)) throw new AppError(400, "You cannot follow yourself");
  const user = await followModel.findUser(id);
  if (!user || user.isBanned || user.hidden) throw new AppError(404, "This person could not be found");
  return { id, user };
}

async function follow(req: Request, res: Response) {
  rateLimit(`follow:${req.user!.id}`, 60, 10 * 60 * 1000, "You are following many people quickly. Please slow down a little.");
  const { id } = await target(req);
  const me = toObjectId(req.user!.id)!;
  const self = await followModel.findUser(me);
  if (self?.hidden) throw new AppError(403, "Your profile is hidden. Make it visible in Settings to follow people.");
  if (await blockedBetween(me, id)) throw new AppError(403, "You cannot follow this person");
  const created = await followModel.follow(me, id);
  if (created) await notificationModel.notify(id, "follow_new", `${req.user!.name} started following you.`, `/people/${req.user!.id}`, req.user!.actingFor?.personId ?? req.user!.id);
  sendResponse(res, { message: "Following", data: { following: true } });
}

async function unfollow(req: Request, res: Response) {
  const id = toObjectId(req.params.userId);
  if (!id) throw new AppError(400, "Invalid user id");
  await followModel.unfollow(toObjectId(req.user!.id)!, id);
  sendResponse(res, { message: "Unfollowed", data: { following: false } });
}

async function mine(req: Request, res: Response) {
  const ids = await followModel.followingIds(toObjectId(req.user!.id)!);
  sendResponse(res, { message: "People you follow", data: { ids: ids.map(String), people: await followModel.listPeople(ids) } });
}

async function suggestions(req: Request, res: Response) {
  const limit = Math.min(12, Math.max(1, Number(req.query.limit) || 5));
  sendResponse(res, { message: "Artists you may like", data: await suggestFor(toObjectId(req.user?.id), limit) });
}

function listOf(kind: "followers" | "following") {
  return async (req: Request, res: Response) => {
    const id = toObjectId(req.params.userId);
    if (!id) throw new AppError(400, "Invalid user id");
    const user = await followModel.findUser(id);
    const viewer = toObjectId(req.user?.id);
    const isOwner = viewer ? viewer.equals(id) : false;
    if (!user || user.isBanned || user.role === "admin" || (user.hidden && !isOwner)) throw new AppError(404, "This person could not be found");
    const blocks = await blockSet(viewer);
    if (blocks.some((b) => b.equals(id))) throw new AppError(404, "This person could not be found");
    const visible = kind === "followers" ? user.followersPublic !== false : user.followingPublic !== false;
    if (!visible && !isOwner) throw new AppError(403, `${user.name} keeps this list private`);
    const page = Math.max(1, Math.min(100, Number(req.query.page) || 1));
    const limit = 20;
    const { items, total } = await followModel.connections(id, kind, (page - 1) * limit, limit, blocks);
    const following = new Set((viewer ? await followModel.followingIds(viewer) : []).map(String));
    sendResponse(res, {
      message: kind === "followers" ? "Followers" : "Following",
      data: {
        items: items.map((person) => ({ ...personCard(person, following), isYou: viewer ? viewer.equals(person._id) : false })),
        meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        private: !visible,
      },
    });
  };
}

export const followController = { follow, unfollow, mine, suggestions, followers: listOf("followers"), following: listOf("following") };
