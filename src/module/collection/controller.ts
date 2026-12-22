import type { Request, Response } from "express";
import type { CollectionDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { personCard } from "../../utils/artist.js";
import { isDemo } from "../../utils/demo.js";
import { toObjectId } from "../../utils/objectId.js";
import { blockedBetween } from "../../utils/privacy.js";
import { rateLimit } from "../../utils/rateLimit.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { userModel } from "../user/model.js";
import { wishlistModel } from "../wishlist/model.js";
import { collectionModel, MAX_COLLECTIONS, MAX_WORKS } from "./model.js";

const meOf = (req: Request) => toObjectId(req.user!.id)!;

async function cards(list: CollectionDoc[]) {
  const summaries = await collectionModel.summariesOf(list);
  return list.map((c, i) => ({ _id: String(c._id), name: c.name, note: c.note, public: c.public, count: summaries[i].count, covers: summaries[i].covers, updatedAt: c.updatedAt }));
}

async function own(req: Request) {
  const id = toObjectId(req.params.id);
  const found = id ? await collectionModel.findById(id) : null;
  if (!found || !found.ownerId.equals(meOf(req))) throw new AppError(404, "This collection could not be found");
  return found;
}

async function mine(req: Request, res: Response) {
  const list = await collectionModel.ofOwner(meOf(req));
  const work = toObjectId(req.query.work as string | undefined);
  sendResponse(res, { message: "Your collections", data: (await cards(list)).map((card, i) => ({ ...card, hasWork: work ? list[i].workIds.some((id) => id.equals(work)) : false })) });
}

async function create(req: Request, res: Response) {
  const me = meOf(req);
  rateLimit(`collection:${me}`, 30, 60 * 60 * 1000, "You have made many collections. Please try again later.");
  if ((await collectionModel.countOf(me)) >= MAX_COLLECTIONS) throw new AppError(400, `You can keep up to ${MAX_COLLECTIONS} collections`);
  const user = await userModel.findById(me);
  // a shared demo account's collections stay private, since every visitor writes them
  const shared = user && isDemo(user) ? false : req.body.public;
  const now = new Date();
  const doc = await collectionModel.insert({ ownerId: me, name: req.body.name, note: req.body.note, public: shared, workIds: [], createdAt: now, updatedAt: now });
  sendResponse(res, { statusCode: 201, message: `“${doc.name}” was made`, data: (await cards([doc]))[0] });
}

async function update(req: Request, res: Response) {
  const found = await own(req);
  const user = await userModel.findById(found.ownerId);
  const change = { ...req.body };
  if (found.adminHidden && change.public) throw new AppError(403, "The Khayal team took this collection off your profile after a report, so it stays private");
  if (user && isDemo(user)) {
    if (change.public) throw new AppError(403, "Collections made with a shared demo account stay private");
    // every visitor can write as a demo account, so the words of a collection already public stay as seeded
    const rewording = ("name" in change && change.name !== found.name) || ("note" in change && change.note !== found.note);
    if (found.public && change.public !== false && rewording) throw new AppError(403, "A shared demo account cannot change the words of a public collection. Make it private first.");
  }
  const updated = await collectionModel.update(found._id, change);
  sendResponse(res, { message: "Saved", data: (await cards([updated!]))[0] });
}

async function remove(req: Request, res: Response) {
  const found = await own(req);
  await collectionModel.remove(found._id);
  sendResponse(res, { message: `“${found.name}” was removed. The works are still saved.` });
}

async function addWork(req: Request, res: Response) {
  const found = await own(req);
  const work = toObjectId(req.params.listingId);
  if (!work || !(await collectionModel.shownWork(work))) throw new AppError(404, "This work could not be found");
  if (found.workIds.some((id) => id.equals(work))) return sendResponse(res, { message: "Already in this collection" });
  if (found.workIds.length >= MAX_WORKS) throw new AppError(400, `A collection holds up to ${MAX_WORKS} works`);
  await collectionModel.addWork(found._id, work);
  // gathering a work also keeps it among your saved works
  await wishlistModel.add(found.ownerId, work);
  sendResponse(res, { message: `Added to “${found.name}”` });
}

async function removeWork(req: Request, res: Response) {
  const found = await own(req);
  const work = toObjectId(req.params.listingId);
  if (!work) throw new AppError(400, "Invalid work");
  await collectionModel.removeWork(found._id, work);
  sendResponse(res, { message: `Removed from “${found.name}”` });
}

// One collection: its owner always sees it; others only when it is public and its owner can be seen.
async function getOne(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  const found = id ? await collectionModel.findById(id) : null;
  const viewer = toObjectId(req.user?.id);
  const mine = Boolean(found && viewer?.equals(found.ownerId));
  const owner = found ? await userModel.findById(found.ownerId) : null;
  const hidden = !found || !owner || (!mine && (!found.public || owner.isBanned || owner.hidden || (viewer && (await blockedBetween(viewer, owner._id)))));
  if (hidden) throw new AppError(404, "This collection could not be found");
  const works = await collectionModel.worksOf(found.workIds);
  sendResponse(res, {
    message: "Collection",
    data: { _id: String(found._id), name: found.name, note: found.note, public: found.public, mine, owner: personCard(owner), count: works.length, works, updatedAt: found.updatedAt },
  });
}

// A person's public collections, for their profile.
async function ofPerson(req: Request, res: Response) {
  const id = toObjectId(req.params.userId);
  const owner = id ? await userModel.findById(id) : null;
  const viewer = toObjectId(req.user?.id);
  if (!owner || owner.isBanned || owner.hidden || (viewer && (await blockedBetween(viewer, owner._id)))) return sendResponse(res, { message: "Collections", data: [] });
  // a public collection whose works are all off view has nothing to show on a profile
  const list = await cards(await collectionModel.ofOwner(owner._id, true));
  sendResponse(res, { message: "Collections", data: list.filter((card) => card.count > 0) });
}

export const collectionController = { mine, create, update, remove, addWork, removeWork, getOne, ofPerson };
