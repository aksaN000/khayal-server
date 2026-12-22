import type { Request, Response } from "express";
import type { ObjectId } from "mongodb";
import { z } from "zod";
import { TARGET_TYPES } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { hasShop } from "../../utils/artist.js";
import { blockedBetween, blockSet } from "../../utils/privacy.js";
import { toObjectId } from "../../utils/objectId.js";
import { rateLimit } from "../../utils/rateLimit.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { targetInfo } from "../appreciation/model.js";
import { notificationModel } from "../notification/model.js";
import { identityOf } from "../post/model.js";
import { commentModel } from "./model.js";
import { excerpt } from "../../utils/excerpt.js";

const listSchema = z.object({ targetType: z.enum(TARGET_TYPES), targetId: z.string().regex(/^[a-f\d]{24}$/i) });

async function addComment(req: Request, res: Response) {
  rateLimit(`comment:${req.user!.id}`, 30, 10 * 60 * 1000, "You are commenting quickly. Please wait a minute.");
  const targetId = toObjectId(req.body.targetId)!;
  const target = await targetInfo(req.body.targetType, targetId);
  if (!target) throw new AppError(404, "This could not be found");
  const me = toObjectId(req.user!.id)!;
  const actor = req.user!.actingFor?.personId ?? req.user!.id;
  const author = await commentModel.findAuthor(me);
  if (!author || author.isBanned) throw new AppError(403, "Your account cannot comment right now");
  const person = toObjectId(actor)!;
  // a block follows the person, so writing as a studio does not get round it
  const blocked = async (other: ObjectId) => (await blockedBetween(me, other)) || (!person.equals(me) && (await blockedBetween(person, other)));
  if (!target.ownerId.equals(me)) {
    if (await blocked(target.ownerId)) throw new AppError(403, "You cannot comment here");
    if (req.body.targetType === "post") {
      const owner = await commentModel.findAuthor(target.ownerId);
      const rule = owner?.commentsFrom ?? "everyone";
      if (rule === "nobody") throw new AppError(403, "Comments are turned off for this post");
      if (rule === "following" && !(await commentModel.ownerFollows(target.ownerId, me))) throw new AppError(403, "Only people this artist follows can comment here");
    }
  }

  let parentId = null;
  let parentAuthor = null;
  if (req.body.parentId) {
    const parent = await commentModel.findById(toObjectId(req.body.parentId)!);
    if (!parent || !parent.targetId.equals(targetId) || parent.targetType !== req.body.targetType || parent.isHidden) throw new AppError(400, "You can only reply to a comment on this page");
    parentId = parent.parentId ?? parent._id;
    parentAuthor = parent.authorId;
  }

  const ownTarget = target.ownerId.equals(me);
  const asStudio = author.kind === "studio" || (ownTarget && hasShop(author) && Boolean(author.businessName) && (req.body.targetType === "listing" || target.postedAs === "studio"));
  const identity = identityOf(author, asStudio ? "studio" : "self");
  const data = await commentModel.insert({
    targetType: req.body.targetType,
    targetId,
    authorId: me,
    author: { name: identity.name, image: identity.image, isArtist: identity.isArtist, asStudio },
    parentId,
    text: req.body.text,
    postedBy: req.user!.actingFor ? { id: person, name: req.user!.actingFor.personName } : null,
    isHidden: false,
    createdAt: new Date(),
  });

  const notes = [];
  if (!target.ownerId.equals(me)) notes.push(notificationModel.notify(target.ownerId, "comment", `${author.name} commented on “${target.title}”.`, target.link, actor));
  if (parentAuthor && !parentAuthor.equals(me) && !parentAuthor.equals(target.ownerId) && !(await blocked(parentAuthor))) {
    notes.push(notificationModel.notify(parentAuthor, "comment_reply", `${author.name} replied to your comment on “${target.title}”.`, target.link, actor));
  }
  await Promise.all(notes);
  sendResponse(res, { statusCode: 201, message: "Comment added", data });
}

async function listComments(req: Request, res: Response) {
  const query = listSchema.parse(req.query);
  const isAdmin = req.user?.role === "admin";
  const blocks = await blockSet(toObjectId(req.user?.id));
  const rows = (await commentModel.forTarget(query.targetType, toObjectId(query.targetId)!, isAdmin)).filter((row) => !blocks.some((id) => id.equals(row.authorId)));
  sendResponse(res, { message: "Comments retrieved", data: rows });
}

async function deleteComment(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid comment id");
  const comment = await commentModel.findById(id);
  if (!comment) throw new AppError(404, "This comment could not be found");
  if (req.user!.role !== "admin" && !comment.authorId.equals(req.user!.id)) throw new AppError(403, "You can only delete your own comments");
  const removed = await commentModel.remove(comment);
  // when the team removes someone's comment, they are told
  if (!comment.authorId.equals(req.user!.id)) await notificationModel.notify(comment.authorId, "content_hidden", `The Khayal team removed your comment: “${excerpt(comment.text, 80)}”`, "/dashboard");
  sendResponse(res, { message: removed > 1 ? "The comment and its replies were deleted" : "The comment was deleted" });
}

// Whether the person looking can comment here, so the page shows the box or says why not before anything is written.
async function rule(req: Request, res: Response) {
  const targetId = toObjectId(req.query.targetId as string);
  const type = req.query.targetType === "listing" ? "listing" : "post";
  const target = targetId ? await targetInfo(type, targetId) : null;
  const me = toObjectId(req.user?.id);
  if (!target || !me || target.ownerId.equals(me)) return sendResponse(res, { message: "Comment rule", data: { canComment: true, reason: null } });
  let reason: string | null = null;
  if (await blockedBetween(me, target.ownerId)) reason = "You cannot comment here";
  else if (type === "post") {
    const owner = await commentModel.findAuthor(target.ownerId);
    const rule = owner?.commentsFrom ?? "everyone";
    if (rule === "nobody") reason = "Comments are turned off for this post";
    if (rule === "following" && !(await commentModel.ownerFollows(target.ownerId, me))) reason = "Only people this artist follows can comment here";
  }
  sendResponse(res, { message: "Comment rule", data: { canComment: !reason, reason } });
}

export const commentController = {
  rule, addComment, listComments, deleteComment };
