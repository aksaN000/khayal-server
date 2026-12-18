import { type Db, MongoClient, ObjectId } from "mongodb";
import type { UserDoc } from "./types.js";

let clientPromise: Promise<MongoClient> | null = null;
let indexesReady: Promise<unknown> | null = null;

export function getClient() {
  if (!clientPromise) {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("MONGODB_URI is not set");
    clientPromise = new MongoClient(uri).connect().catch((error) => {
      clientPromise = null;
      throw error;
    });
  }
  return clientPromise;
}

function ensureIndexes(db: Db) {
  const c = (name: string) => db.collection(name);
  return Promise.all([
    c("categories").createIndex({ slug: 1 }, { unique: true }),
    c("listings").createIndex({ status: 1, createdAt: -1 }),
    c("listings").createIndex({ sellerId: 1, createdAt: -1 }),
    c("listings").createIndex({ categoryId: 1, status: 1, price: 1 }),
    c("listings").createIndex({ title: "text", description: "text", medium: "text" }),
    c("orders").createIndex({ buyerId: 1, createdAt: -1 }),
    c("orders").createIndex({ sellerId: 1, createdAt: -1 }),
    c("orders").createIndex({ listingId: 1, status: 1 }),
    c("orders").createIndex(
      { stripeSessionId: 1 },
      { unique: true, partialFilterExpression: { stripeSessionId: { $type: "string" } } },
    ),
    c("payments").createIndex({ transactionId: 1 }, { unique: true }),
    c("payments").createIndex({ orderId: 1 }),
    c("reviews").createIndex({ orderId: 1 }, { unique: true }),
    c("reviews").createIndex({ sellerId: 1, createdAt: -1 }),
    c("sellerApplications").createIndex({ userId: 1, createdAt: -1 }),
    c("sellerApplications").createIndex({ status: 1, createdAt: -1 }),
    c("notifications").createIndex({ userId: 1, createdAt: -1 }),
    c("follows").createIndex({ followerId: 1, followingId: 1 }, { unique: true }),
    c("follows").createIndex({ followingId: 1, createdAt: -1 }),
    c("posts").createIndex({ authorId: 1, createdAt: -1 }),
    c("posts").createIndex({ createdAt: -1 }),
    c("comments").createIndex({ targetType: 1, targetId: 1, createdAt: 1 }),
    c("appreciations").createIndex({ userId: 1, targetType: 1, targetId: 1 }, { unique: true }),
    c("shows").createIndex({ opensAt: -1 }),
    c("conversations").createIndex({ "participants.userId": 1, lastMessageAt: -1 }),
    c("conversations").createIndex({ pairKey: 1, contextKey: 1 }, { unique: true }),
    c("messages").createIndex({ conversationId: 1, seq: 1 }, { unique: true }),
    c("messages").createIndex({ senderId: 1, clientId: 1 }, { unique: true }),
    c("messages").createIndex({ text: "text" }),
    c("blocks").createIndex({ blockerId: 1, blockedId: 1 }, { unique: true }),
    c("reports").createIndex({ status: 1, createdAt: -1 }),
  ]);
}

export async function getDb(): Promise<Db> {
  const client = await getClient();
  const db = client.db(process.env.DB_NAME ?? "khayal_dev");
  indexesReady ??= ensureIndexes(db).catch((error) => {
    indexesReady = null;
    throw error;
  });
  await indexesReady;
  return db;
}

export async function users() {
  return (await getDb()).collection<UserDoc>("user");
}

export function toObjectId(id: unknown) {
  if (typeof id !== "string") return null;
  return ObjectId.isValid(id) && String(new ObjectId(id)) === id ? new ObjectId(id) : null;
}

export async function closeDb() {
  if (clientPromise) await (await clientPromise).close();
  clientPromise = null;
  indexesReady = null;
}
