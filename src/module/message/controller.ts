import type { Request, Response } from "express";
import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import { type ConversationDoc, EDIT_MINUTES, type ListingDoc, type MessageDoc, type MessageWork, UNSEND_MINUTES, type UserDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { hasShop, personCard } from "../../utils/artist.js";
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
import { createCustomPiece } from "../listing/service.js";
import { listingModel } from "../listing/model.js";
import { pageQuery } from "./validation.js";

const PAGE = 40;

// A public work, or a custom piece when the conversation is between its artist and the person it was made for.
async function findWork(id: string | undefined, between: ObjectId[]): Promise<MessageWork | null> {
  const workId = toObjectId(id);
  if (!workId) return null;
  const work = await getDB()
    .collection<ListingDoc>("listings")
    .findOne(
      { _id: workId, $or: [{ status: { $in: ["approved", "sold"] }, customFor: null }, { status: { $in: ["reserved", "sold"] }, customFor: { $in: between }, sellerId: { $in: between } }] },
      { projection: { title: 1, images: 1, sellerId: 1 } },
    );
  if (!work) throw new AppError(404, "This work could not be found");
  return { _id: work._id, title: work.title, image: work.images[0]?.thumb ?? work.images[0]?.url ?? "", sellerId: work.sellerId };
}

async function reason(actor: Actor, other: UserDoc | null, conversation: ConversationDoc | null, work: MessageWork | null, commission = false) {
  const { me, person } = actor;
  if (!other || other.isBanned || other.role === "admin") return "This person could not be found";
  if (me._id.equals(other._id)) return "You cannot message yourself";
  if (other.kind === "studio" && accessOf(other, person._id)) return `You are part of ${other.name}, so you can talk with the team inside the studio instead.`;
  if (me.kind === "studio" && accessOf(me, other._id)) return `${other.name} is part of ${me.name}. Talk to them from your own account.`;
  if ((await blockedBetween(me._id, other._id)) || (!person._id.equals(me._id) && (await blockedBetween(person._id, other._id)))) return "You cannot message this person";
  if (isDemo(person) && !isSample(other)) return "Demo accounts can only write to the sample artists. Create your own account to message anyone.";
  if (!isSample(person) && (await demoCan(other, "messages"))) return "This inbox is read by a shared demo account, so it cannot receive private messages.";
  if (conversation) return null;
  if (me.hidden) return "Your profile is hidden. Make it visible in Settings to start a new conversation.";
  if (other.hidden) return "This person could not be found";
  if (work?.sellerId.equals(other._id)) return null;
  // an artist open for commissions takes requests even from people they do not follow
  if (commission && other.commissions?.open && hasShop(other)) return null;
  const rule = other.messagesFrom ?? "everyone";
  if (rule === "nobody") return "This person is not taking new messages. You can still ask about one of their works from its page.";
  if (rule === "following" && !(await userModel.isFollowing(other._id, me._id))) return "Only people they follow can message them. You can still ask about one of their works from its page.";
  return null;
}

const minutesSince = (date: Date) => (Date.now() - date.getTime()) / 60_000;
const snippet = (message: MessageDoc) => (message.text ? message.text.slice(0, 140) : message.images?.length ? "Photo" : message.work ? message.work.title : "");

// Only the person who wrote a message may change it, even inside a shared studio inbox.
const wroteIt = (message: MessageDoc, actor: Actor) =>
  message.senderId.equals(actor.me._id) && (message.sentBy ? message.sentBy.id.equals(actor.person._id) : !actor.sentBy);

function reactionsOf(message: MessageDoc, me: ObjectId) {
  const groups = new Map<string, { emoji: string; count: number; mine: boolean }>();
  for (const r of message.reactions ?? []) {
    const group = groups.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false };
    group.count += 1;
    group.mine ||= r.by.equals(me);
    groups.set(r.emoji, group);
  }
  return [...groups.values()];
}

function view(message: MessageDoc, me: ObjectId, person: ObjectId) {
  const authored = message.senderId.equals(me) && (message.sentBy ? message.sentBy.id.equals(person) : true);
  const unsent = Boolean(message.unsentAt);
  return {
    images: message.images ?? [],
    replyTo: message.replyTo ? { seq: message.replyTo.seq, text: message.replyTo.text, mine: message.replyTo.senderId.equals(me) } : null,
    reactions: reactionsOf(message, me),
    edited: Boolean(message.editedAt),
    unsent,
    canEdit: authored && !unsent && Boolean(message.text) && minutesSince(message.createdAt) < EDIT_MINUTES,
    canUnsend: authored && !unsent && minutesSince(message.createdAt) < UNSEND_MINUTES,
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

async function ping(conversationId: ObjectId, other: ObjectId, me: ObjectId, kind: "message" | "read" | "typing", by?: { id: ObjectId; name: string }) {
  const people = [...(await studioModel.audienceOf(other, "messages")), ...(await studioModel.audienceOf(me, "messages"))];
  // the typist never needs to hear about their own typing
  await publish(by ? people.filter((id) => !id.equals(by.id)) : people, { kind, conversationId: String(conversationId), ...(by ? { by: by.name, from: String(by.id) } : {}) });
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
        pinned: Boolean(mineOf(conversation, me).pinned),
        muted: Boolean(mineOf(conversation, me).muted),
        archived: Boolean(mineOf(conversation, me).archived),
      };
    })
    .filter((row) => row !== null)
    // pinned conversations first, each group newest first
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));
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
  const [other, conversation, work] = await Promise.all([userModel.findById(otherId), messageModel.findBetween(me._id, otherId), findWork(req.query.work as string | undefined, [me._id, otherId])]);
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
  rateLimit(`message:${actor.person._id}`, 30, 60 * 1000, "You are sending messages quickly. Please wait a moment.");
  const [other, existing, work] = await Promise.all([userModel.findById(otherId), messageModel.findBetween(me._id, otherId), findWork(req.body.workId, [me._id, otherId])]);
  const why = await reason(actor, other, existing && existing.lastSeq > 0 ? existing : null, work, Boolean(req.body.commission));
  if (why) throw new AppError(why === "This person could not be found" ? 404 : 403, why);
  if (!existing) rateLimit(`message-new:${actor.person._id}`, 20, 60 * 60 * 1000, "You have started many new conversations. Please try again later.");
  const conversation = existing ?? (await messageModel.openBetween(me._id, otherId));
  const message = await messageModel.send(conversation._id, me._id, req.body.clientId, req.body.text, work, actor.sentBy, { images: req.body.images });
  if (message.seq === 1 && !(existing && existing.lastSeq > 0)) await notificationModel.notify(otherId, "message_new", `${me.name} wrote to you${work ? ` about ${work.title}` : ""}.`, `/messages?c=${conversation._id}`, actor.person._id);
  await ping(conversation._id, otherId, me._id, "message");
  sendResponse(res, { statusCode: 201, message: "Sent", data: { conversationId: String(conversation._id), message: view(message, me._id, actor.person._id) } });
}

async function thread(req: Request, res: Response) {
  const actor = await loadMe(req);
  const { me } = actor;
  const conversation = await memberConversation(req, me._id);
  const query = pageQuery.parse(req.query);
  // taken before reading, so anything changed while this request runs is caught by the next poll
  const now = new Date();
  const other = await userModel.findById(otherOf(conversation, me._id).userId);
  const [rows, why] = await Promise.all([messageModel.page(conversation._id, { ...query, limit: PAGE }), reason(actor, other, conversation, null)]);
  const newest = rows.at(-1)?.seq ?? 0;
  // reading the latest page clears the thread, including any number a failed send left unused
  const readTo = query.after !== undefined && rows.length === PAGE ? newest : Math.max(newest, conversation.lastSeq);
  if (query.seen && query.before === undefined && readTo > mineOf(conversation, me._id).lastReadSeq) {
    await messageModel.markRead(conversation._id, me._id, readTo);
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
      changed: query.since ? (await messageModel.changedSince(conversation._id, query.since, query.after ?? conversation.lastSeq)).map((row) => view(row, me._id, actor.person._id)) : [],
      now,
      pinned: Boolean(mineOf(conversation, me._id).pinned),
      muted: Boolean(mineOf(conversation, me._id).muted),
      archived: Boolean(mineOf(conversation, me._id).archived),
    },
  });
}

async function reply(req: Request, res: Response) {
  const actor = await loadMe(req);
  const { me } = actor;
  const conversation = await memberConversation(req, me._id);
  rateLimit(`message:${actor.person._id}`, 30, 60 * 1000, "You are sending messages quickly. Please wait a moment.");
  const otherId = otherOf(conversation, me._id).userId;
  const [other, work] = await Promise.all([userModel.findById(otherId), findWork(req.body.workId, [me._id, otherId])]);
  const why = await reason(actor, other, conversation, work);
  if (why) throw new AppError(403, why);
  const quoted = req.body.replyTo ? await messageModel.findBySeq(conversation._id, req.body.replyTo) : null;
  const replyTo = quoted && !quoted.unsentAt ? { seq: quoted.seq, text: snippet(quoted), senderId: quoted.senderId } : null;
  const message = await messageModel.send(conversation._id, me._id, req.body.clientId, req.body.text, work, actor.sentBy, { images: req.body.images, replyTo });
  await ping(conversation._id, otherOf(conversation, me._id).userId, me._id, "message");
  sendResponse(res, { statusCode: 201, message: "Sent", data: view(message, me._id, actor.person._id) });
}

async function offerPiece(req: Request, res: Response) {
  const actor = await loadMe(req);
  const { me } = actor;
  const conversation = await memberConversation(req, me._id);
  const other = await userModel.findById(otherOf(conversation, me._id).userId);
  const why = await reason(actor, other, conversation, null);
  if (why || !other) throw new AppError(403, why ?? "This person could not be found");
  const sells = me.kind === "studio" ? Boolean(req.user!.actingFor?.permissions.includes("works")) : me.role === "seller" && me.sellerStatus === "approved";
  if (!sells) throw new AppError(403, me.kind === "studio" ? "Your role does not cover the studio's works" : "You need to be approved to sell on Khayal first, under your own name or a studio, so the piece can be paid for");
  if (other.kind === "studio") throw new AppError(400, "Custom pieces are made for a person");
  rateLimit(`offer:${actor.person._id}`, 10, 60 * 60 * 1000, "You have offered many pieces. Please try again later.");
  const { clientId, ...piece } = req.body;
  const sent = await messageModel.findByClientId(me._id, clientId);
  if (sent) return sendResponse(res, { statusCode: 201, message: "Already offered", data: { listingId: String(sent.work?._id ?? ""), message: view(sent, me._id, actor.person._id) } });
  const listing = await createCustomPiece(me, other._id, conversation._id, piece, actor.sentBy);
  const work = { _id: listing._id, title: listing.title, image: listing.images[0].thumb ?? listing.images[0].url, sellerId: me._id };
  const first = other.name.split(" ")[0];
  const message = await messageModel.send(conversation._id, me._id, clientId, `I made this for you, ${first}. It is kept for you alone; you can collect it from here.`, work, actor.sentBy);
  await ping(conversation._id, other._id, me._id, "message");
  await notificationModel.notify(other._id, "custom_piece", `${me.name} finished a piece for you: "${listing.title}".`, `/listings/${listing._id}`);
  sendResponse(res, { statusCode: 201, message: `Offered to ${first}`, data: { listingId: String(listing._id), message: view(message, me._id, actor.person._id) } });
}

async function ownMessage(req: Request, needsReply = true) {
  const actor = await loadMe(req);
  const conversation = await memberConversation(req, actor.me._id);
  const message = await messageModel.findBySeq(conversation._id, Number(req.params.seq));
  if (!message) throw new AppError(404, "This message could not be found");
  // after a block, nothing new reaches the other side; taking a message back is still allowed
  if (needsReply) await canStillTalk(actor, conversation);
  return { actor, conversation, message };
}

async function canStillTalk(actor: Actor, conversation: ConversationDoc) {
  const why = await reason(actor, await userModel.findById(otherOf(conversation, actor.me._id).userId), conversation, null);
  if (why) throw new AppError(403, why);
}

const gone = (note: string) => {
  throw new AppError(409, note);
};

const changed = async (res: Response, actor: Actor, conversation: ConversationDoc, message: MessageDoc | null, note: string) => {
  await ping(conversation._id, otherOf(conversation, actor.me._id).userId, actor.me._id, "message");
  sendResponse(res, { message: note, data: message ? view(message, actor.me._id, actor.person._id) : null });
};

async function editMessage(req: Request, res: Response) {
  const { actor, conversation, message } = await ownMessage(req);
  if (!wroteIt(message, actor)) throw new AppError(403, "You can only edit your own messages");
  if (message.unsentAt || !message.text) throw new AppError(409, "This message cannot be edited");
  if (minutesSince(message.createdAt) >= EDIT_MINUTES) throw new AppError(409, `Messages can be edited for ${EDIT_MINUTES} minutes after sending`);
  await changed(res, actor, conversation, (await messageModel.editText(message, req.body.text)) ?? gone("This message was unsent"), "Edited");
}

async function unsendMessage(req: Request, res: Response) {
  const { actor, conversation, message } = await ownMessage(req, false);
  if (!wroteIt(message, actor)) throw new AppError(403, "You can only unsend your own messages");
  if (message.unsentAt) return changed(res, actor, conversation, message, "Already unsent");
  if (minutesSince(message.createdAt) >= UNSEND_MINUTES) throw new AppError(409, `Messages can be unsent for ${UNSEND_MINUTES} minutes after sending`);
  const unsent = await messageModel.unsend(message);
  // unsending an offer takes the piece back too, as long as nobody has started paying
  const offer = Boolean(unsent && message.work && message.work.sellerId.equals(actor.me._id));
  const withdrawn = offer ? (await listingModel.withdrawCustomPiece(message.work!._id, conversation._id)).deletedCount > 0 : false;
  const note = offer && !withdrawn ? "Unsent. The piece stays, because they have started paying for it" : "Unsent for everyone";
  await changed(res, actor, conversation, unsent ?? (await messageModel.findBySeq(conversation._id, message.seq)), note);
}

async function reactMessage(req: Request, res: Response) {
  const { actor, conversation, message } = await ownMessage(req);
  if (message.unsentAt) throw new AppError(409, "This message was unsent");
  await changed(res, actor, conversation, (await messageModel.react(message, actor.me._id, req.body.emoji)) ?? gone("This message was unsent"), req.body.emoji ? "Reacted" : "Reaction removed");
}

async function typing(req: Request, res: Response) {
  const actor = await loadMe(req);
  const conversation = await memberConversation(req, actor.me._id);
  await canStillTalk(actor, conversation);
  rateLimit(`typing:${actor.person._id}`, 40, 60 * 1000, "Slow down");
  await ping(conversation._id, otherOf(conversation, actor.me._id).userId, actor.me._id, "typing", { id: actor.person._id, name: actor.person.name });
  sendResponse(res, { message: "Typing" });
}

async function setConversation(req: Request, res: Response) {
  const actor = await loadMe(req);
  const conversation = await memberConversation(req, actor.me._id);
  await messageModel.setState(conversation._id, actor.me._id, req.body);
  sendResponse(res, { message: req.body.archived ? "Archived" : req.body.archived === false ? "Back in your inbox" : "Saved", data: req.body });
}

export const messageController = { inbox, unread, withPerson, start, thread, reply, editMessage, unsendMessage, reactMessage, typing, setConversation, offerPiece };
