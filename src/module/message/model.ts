import { MongoServerError, type ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { ConversationDoc, MessageDoc, MessageWork } from "../../types/index.js";

const conversations = () => getDB().collection<ConversationDoc>("conversations");
const messages = () => getDB().collection<MessageDoc>("messages");

const pairKey = (a: ObjectId, b: ObjectId) => [String(a), String(b)].sort().join(":");

function findById(id: ObjectId) {
  return conversations().findOne({ _id: id });
}

function findBetween(a: ObjectId, b: ObjectId) {
  return conversations().findOne({ key: pairKey(a, b) });
}

async function openBetween(a: ObjectId, b: ObjectId) {
  const now = new Date();
  return conversations().findOneAndUpdate(
    { key: pairKey(a, b) },
    {
      $setOnInsert: {
        key: pairKey(a, b),
        participants: [
          { userId: a, lastReadSeq: 0 },
          { userId: b, lastReadSeq: 0 },
        ],
        lastSeq: 0,
        lastMessage: null,
        lastMessageAt: now,
        createdAt: now,
      },
    },
    { upsert: true, returnDocument: "after" },
  ) as Promise<ConversationDoc>;
}

function listFor(userId: ObjectId, limit = 50) {
  return conversations()
    .find({ "participants.userId": userId, lastSeq: { $gt: 0 } })
    .sort({ lastMessageAt: -1 })
    .limit(limit)
    .toArray();
}

async function unreadCount(userId: ObjectId) {
  const [row] = await conversations()
    .aggregate<{ count: number }>([
      { $match: { "participants.userId": userId, lastSeq: { $gt: 0 } } },
      { $project: { me: { $first: { $filter: { input: "$participants", cond: { $eq: ["$$this.userId", userId] } } } }, lastSeq: 1 } },
      // muted conversations still show their unread count, but never add to the header badge
      { $match: { $expr: { $and: [{ $gt: ["$lastSeq", "$me.lastReadSeq"] }, { $ne: ["$me.muted", true] }] } } },
      { $count: "count" },
    ])
    .toArray();
  return row?.count ?? 0;
}

// Older messages edited, unsent or reacted to since the last look, so every open thread stays current.
function changedSince(conversationId: ObjectId, since: Date, belowSeq: number) {
  return messages().find({ conversationId, seq: { $lte: belowSeq }, updatedAt: { $gt: since } }).sort({ seq: 1 }).limit(100).toArray();
}

function findBySeq(conversationId: ObjectId, seq: number) {
  return messages().findOne({ conversationId, seq });
}

const preview = (text: string, work: MessageWork | null, images: { url: string }[]) =>
  text || (images.length ? (images.length === 1 ? "Sent a photo" : `Sent ${images.length} photos`) : work ? `Shared ${work.title}` : "");

function page(conversationId: ObjectId, { after, before, limit }: { after?: number; before?: number; limit: number }) {
  if (after !== undefined) return messages().find({ conversationId, seq: { $gt: after } }).sort({ seq: 1 }).limit(limit).toArray();
  const filter = before !== undefined ? { conversationId, seq: { $lt: before } } : { conversationId };
  return messages()
    .find(filter)
    .sort({ seq: -1 })
    .limit(limit)
    .toArray()
    .then((rows) => rows.reverse());
}

type Extras = { images?: { url: string; thumb: string }[]; replyTo?: MessageDoc["replyTo"] };

async function send(conversationId: ObjectId, senderId: ObjectId, clientId: string, text: string, work: MessageWork | null, sentBy: { id: ObjectId; name: string } | null = null, extras: Extras = {}) {
  const existing = await messages().findOne({ senderId, clientId });
  if (existing) return existing;
  const now = new Date();
  const images = extras.images ?? [];
  // a new message brings an archived conversation back for both people
  const conversation = await conversations().findOneAndUpdate(
    { _id: conversationId },
    { $inc: { lastSeq: 1 }, $set: { lastMessage: { text: preview(text, work, images), senderId, at: now }, lastMessageAt: now, "participants.$[].archived": false } },
    { returnDocument: "after" },
  );
  const seq = conversation!.lastSeq;
  const doc: Omit<MessageDoc, "_id"> = { conversationId, seq, senderId, clientId, text, work, sentBy, images, replyTo: extras.replyTo ?? null, reactions: [], createdAt: now, updatedAt: now };
  try {
    const result = await messages().insertOne(doc as MessageDoc);
    await markRead(conversationId, senderId, seq);
    return { _id: result.insertedId, ...doc };
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return (await messages().findOne({ senderId, clientId }))!;
    throw error;
  }
}

function markRead(conversationId: ObjectId, userId: ObjectId, seq: number) {
  return conversations().updateOne(
    { _id: conversationId },
    { $max: { "participants.$[me].lastReadSeq": seq } },
    { arrayFilters: [{ "me.userId": userId }] },
  );
}

async function removeAllFor(userId: ObjectId) {
  const ids = await conversations().distinct("_id", { "participants.userId": userId });
  await Promise.all([messages().deleteMany({ conversationId: { $in: ids } }), conversations().deleteMany({ _id: { $in: ids } })]);
  return ids.length;
}

function forgetSender(personId: ObjectId) {
  return messages().updateMany({ "sentBy.id": personId }, { $set: { "sentBy.name": "Former member" } });
}

async function change(message: MessageDoc, set: Partial<MessageDoc>, preview_?: string) {
  const now = new Date();
  await messages().updateOne({ _id: message._id }, { $set: { ...set, updatedAt: now } });
  // the inbox preview follows the last message
  if (preview_ !== undefined) await conversations().updateOne({ _id: message.conversationId, lastSeq: message.seq }, { $set: { "lastMessage.text": preview_ } });
  return messages().findOne({ _id: message._id });
}

const editText = (message: MessageDoc, text: string) => change(message, { text, editedAt: new Date() }, text);
const unsend = (message: MessageDoc) => change(message, { text: "", images: [], work: null, replyTo: null, reactions: [], unsentAt: new Date() }, "Message unsent");

async function react(message: MessageDoc, by: ObjectId, emoji: string | null) {
  const reactions = (message.reactions ?? []).filter((r) => !r.by.equals(by));
  return change(message, { reactions: emoji ? [...reactions, { by, emoji }] : reactions });
}

function setState(conversationId: ObjectId, userId: ObjectId, state: { pinned?: boolean; muted?: boolean; archived?: boolean }) {
  const set = Object.fromEntries(Object.entries(state).map(([key, value]) => [`participants.$[me].${key}`, value]));
  return conversations().updateOne({ _id: conversationId }, { $set: set }, { arrayFilters: [{ "me.userId": userId }] });
}

export const messageModel = { forgetSender, findById, findBetween, openBetween, listFor, unreadCount, page, send, markRead, removeAllFor, changedSince, findBySeq, editText, unsend, react, setState };
