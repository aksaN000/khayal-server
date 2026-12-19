import type { Request, Response } from "express";
import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { ConversationDoc, ListingDoc, MessageDoc, MessageWork, UserDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { personCard } from "../../utils/artist.js";
import { toObjectId } from "../../utils/objectId.js";
import { demoCan, isDemo, isSample } from "../../utils/demo.js";
import { accessOf, can } from "../../utils/studio.js";
import { blockedBetween } from "../../utils/privacy.js";
import { rateLimit } from "../../utils/rateLimit.js";
import { publish } from "../../utils/realtime.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { notificationModel } from "../notification/model.js";
import { studioModel } from "../studio/model.js";
import { userModel } from "../user/model.js";
import { messageModel } from "./model.js";
import { pageQuery } from "./validation.js";

const PAGE = 40;

async function findWork(id: string | undefined): Promise<MessageWork | null> {
  const workId = toObjectId(id);
  if (!workId) return null;
  const work = await getDB()
    .collection<ListingDoc>("listings")
    .findOne({ _id: workId, status: { $in: ["approved", "sold"] } }, { projection: { title: 1, images: 1, sellerId: 1 } });
  if (!work) throw new AppError(404, "This work could not be found");
  return { _id: work._id, title: work.title, image: work.images[0]?.thumb ?? work.images[0]?.url ?? "", sellerId: work.sellerId };
}

async function reason(actor: Actor, other: UserDoc | null, conversation: ConversationDoc | null, work: MessageWork | null) {
  const { me, person } = actor;
  if (!other || other.isBanned || other.role === "admin") return "This person could not be found";
  if (me._id.equals(other._id)) return "You cannot message yourself";
  if (other.kind === "studio" && accessOf(other, person._id)) return `You are part of ${other.name}, so you can talk with the team inside the studio instead.`;
  if (me.kind === "studio" && accessOf(me, other._id)) return `${other.name} is part of ${me.name}. Talk to them from your own account.`;
  if (await blockedBetween(me._id, other._id)) return "You cannot message this person";
  if (isDemo(person) && !isSample(other)) return "Demo accounts can only write to the sample artists. Create your own account to message anyone.";
  if (!isSample(person) && (await demoCan(other, "messages"))) return "This inbox is read by a shared demo account, so it cannot receive private messages.";
  if (conversation) return null;
  if (me.hidden) return "Your profile is hidden. Make it visible in Settings to start a new conversation.";
  if (other.hidden) return "This person could not be found";
  if (work?.sellerId.equals(other._id)) return null;
  const rule = other.messagesFrom ?? "everyone";
  if (rule === "nobody") return "This person is not taking new messages. You can still ask about one of their works from its page.";
  if (rule === "following" && !(await userModel.isFollowing(other._id, me._id))) return "Only people they follow can message them. You can still ask about one of their works from its page.";
  return null;
}

function view(message: MessageDoc, me: ObjectId, person: ObjectId) {
  return {
    _id: String(message._id),
    seq: message.seq,
    mine: message.senderId.equals(me),
    by: message.sentBy?.name ?? null,
    byYou: message.sentBy ? message.sentBy.id.equals(person) : message.senderId.equals(person),
    text: message.text,
    work: message.work ? { _id: String(message.work._id), title: message.work.title, image: message.work.image } : null,
    createdAt: message.createdAt,
  };
}

const blockedByMe = (me: UserDoc, other: ObjectId) => Boolean(me.blocked?.some((id) => id.equals(other)));

async function ping(conversationId: ObjectId, other: ObjectId, me: ObjectId, kind: "message" | "read") {
  const people = [...(await studioModel.audienceOf(other, "messages")), ...(await studioModel.audienceOf(me, "messages"))];
  await publish(people, { kind, conversationId: String(conversationId) });
}

const otherOf = (conversation: ConversationDoc, me: ObjectId) => conversation.participants.find((p) => !p.userId.equals(me))!;
const mineOf = (conversation: ConversationDoc, me: ObjectId) => conversation.participants.find((p) => p.userId.equals(me))!;

type Actor = { me: UserDoc; person: UserDoc; sentBy: { id: ObjectId; name: string } | null };

async function loadMe(req: Request): Promise<Actor> {
  const me = await userModel.findById(toObjectId(req.user!.id)!);
  if (!me || me.isBanned) throw new AppError(403, "Your account cannot send messages right now");
  if (me.role === "admin") throw new AppError(403, "Admin accounts reach people by email");
  const acting = req.user!.actingFor;
  const person = acting ? await userModel.findById(toObjectId(acting.personId)!) : me;
  if (!person || person.isBanned) throw new AppError(403, "Your account cannot send messages right now");
  return { me, person, sentBy: acting ? { id: person._id, name: person.name } : null };
}

async function memberConversation(req: Request, me: ObjectId) {
  const id = toObjectId(req.params.id);
  const conversation = id ? await messageModel.findById(id) : null;
  if (!conversation || !conversation.participants.some((p) => p.userId.equals(me))) throw new AppError(404, "This conversation could not be found");
  return conversation;
}

async function inbox(req: Request, res: Response) {
  const me = toObjectId(req.user!.id)!;
  const list = await messageModel.listFor(me);
  const people = new Map((await userModel.cardsByIds(list.map((c) => otherOf(c, me).userId))).map((u) => [String(u._id), u]));
  const data = list
    .map((conversation) => {
      const person = people.get(String(otherOf(conversation, me).userId));
      if (!person) return null;
      return {
        _id: String(conversation._id),
        person: personCard(person),
        lastMessage: conversation.lastMessage ? { text: conversation.lastMessage.text, mine: conversation.lastMessage.senderId.equals(me), at: conversation.lastMessage.at } : null,
        unread: Math.max(0, conversation.lastSeq - mineOf(conversation, me).lastReadSeq),
      };
    })
    .filter(Boolean);
  sendResponse(res, { message: "Conversations", data });
}

async function unread(req: Request, res: Response) {
  const me = toObjectId(req.user!.id)!;
  const answerable = (await studioModel.studiosOf(me)).filter((studio) => !studio.isBanned && can(accessOf(studio, me), "messages"));
  const [count, ...counts] = await Promise.all([messageModel.unreadCount(me), ...answerable.map((studio) => messageModel.unreadCount(studio._id))]);
  const studios = Object.fromEntries(answerable.map((studio, index) => [String(studio._id), counts[index]]));
  sendResponse(res, { message: "Unread conversations", data: { count, studios } });
}

async function withPerson(req: Request, res: Response) {
  const actor = await loadMe(req);
  const { me } = actor;
  const otherId = toObjectId(req.params.userId);
  if (!otherId) throw new AppError(400, "Invalid person");
  const [other, conversation, work] = await Promise.all([userModel.findById(otherId), messageModel.findBetween(me._id, otherId), findWork(req.query.work as string | undefined)]);
  const why = await reason(actor, other, conversation, work);
  if (!other || why === "This person could not be found") throw new AppError(404, "This person could not be found");
  sendResponse(res, {
    message: "Conversation",
    data: {
      person: personCard(other),
      conversationId: conversation && conversation.lastSeq > 0 ? String(conversation._id) : null,
      canMessage: why === null,
      reason: why,
      blockedByYou: blockedByMe(me, otherId),
      work: work ? { _id: String(work._id), title: work.title, image: work.image } : null,
    },
  });
}

async function start(req: Request, res: Response) {
  const actor = await loadMe(req);
  const { me } = actor;
  const otherId = toObjectId(req.params.userId);
  if (!otherId) throw new AppError(400, "Invalid person");
  rateLimit(`message:${me._id}`, 30, 60 * 1000, "You are sending messages quickly. Please wait a moment.");
  const [other, existing, work] = await Promise.all([userModel.findById(otherId), messageModel.findBetween(me._id, otherId), findWork(req.body.workId)]);
  const why = await reason(actor, other, existing && existing.lastSeq > 0 ? existing : null, work);
  if (why) throw new AppError(why === "This person could not be found" ? 404 : 403, why);
  if (!existing) rateLimit(`message-new:${me._id}`, 20, 60 * 60 * 1000, "You have started many new conversations. Please try again later.");
  const conversation = existing ?? (await messageModel.openBetween(me._id, otherId));
  const message = await messageModel.send(conversation._id, me._id, req.body.clientId, req.body.text, work, actor.sentBy);
  if (message.seq === 1 && !(existing && existing.lastSeq > 0)) await notificationModel.notify(otherId, "message_new", `${me.name} wrote to you${work ? ` about ${work.title}` : ""}.`, `/messages?c=${conversation._id}`);
  await ping(conversation._id, otherId, me._id, "message");
  sendResponse(res, { statusCode: 201, message: "Sent", data: { conversationId: String(conversation._id), message: view(message, me._id, actor.person._id) } });
}

async function thread(req: Request, res: Response) {
  const actor = await loadMe(req);
  const { me } = actor;
  const conversation = await memberConversation(req, me._id);
  const query = pageQuery.parse(req.query);
  const other = await userModel.findById(otherOf(conversation, me._id).userId);
  const [rows, why] = await Promise.all([messageModel.page(conversation._id, { ...query, limit: PAGE }), reason(actor, other, conversation, null)]);
  const newest = rows.at(-1)?.seq ?? 0;
  if (query.before === undefined && newest > mineOf(conversation, me._id).lastReadSeq) {
    await messageModel.markRead(conversation._id, me._id, newest);
    await ping(conversation._id, otherOf(conversation, me._id).userId, me._id, "read");
  }
  sendResponse(res, {
    message: "Messages",
    data: {
      _id: String(conversation._id),
      person: other ? personCard(other) : { _id: String(otherOf(conversation, me._id).userId), name: "Former member", image: null },
      canReply: why === null,
      reason: why,
      blockedByYou: blockedByMe(me, otherOf(conversation, me._id).userId),
      // "Seen" works both ways: if either side turned read receipts off, neither sees them
      theirReadSeq: actor.person.readReceipts === false || other?.readReceipts === false ? 0 : otherOf(conversation, me._id).lastReadSeq,
      hasMore: query.after === undefined && rows.length === PAGE && rows[0].seq > 1,
      messages: rows.map((row) => view(row, me._id, actor.person._id)),
    },
  });
}

async function reply(req: Request, res: Response) {
  const actor = await loadMe(req);
  const { me } = actor;
  const conversation = await memberConversation(req, me._id);
  rateLimit(`message:${me._id}`, 30, 60 * 1000, "You are sending messages quickly. Please wait a moment.");
  const [other, work] = await Promise.all([userModel.findById(otherOf(conversation, me._id).userId), findWork(req.body.workId)]);
  const why = await reason(actor, other, conversation, work);
  if (why) throw new AppError(403, why);
  const message = await messageModel.send(conversation._id, me._id, req.body.clientId, req.body.text, work, actor.sentBy);
  await ping(conversation._id, otherOf(conversation, me._id).userId, me._id, "message");
  sendResponse(res, { statusCode: 201, message: "Sent", data: view(message, me._id, actor.person._id) });
}

export const messageController = { inbox, unread, withPerson, start, thread, reply };
