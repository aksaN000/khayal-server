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
      { $match: { $expr: { $gt: ["$lastSeq", "$me.lastReadSeq"] } } },
      { $count: "count" },
    ])
    .toArray();
  return row?.count ?? 0;
}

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

async function send(conversationId: ObjectId, senderId: ObjectId, clientId: string, text: string, work: MessageWork | null, sentBy: { id: ObjectId; name: string } | null = null) {
  const existing = await messages().findOne({ senderId, clientId });
  if (existing) return existing;
  const now = new Date();
  const conversation = await conversations().findOneAndUpdate(
    { _id: conversationId },
    { $inc: { lastSeq: 1 }, $set: { lastMessage: { text: text || (work ? `Shared ${work.title}` : ""), senderId, at: now }, lastMessageAt: now } },
    { returnDocument: "after" },
  );
  const seq = conversation!.lastSeq;
  const doc = { conversationId, seq, senderId, clientId, text, work, sentBy, createdAt: now };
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

export const messageModel = { forgetSender, findById, findBetween, openBetween, listFor, unreadCount, page, send, markRead, removeAllFor };
