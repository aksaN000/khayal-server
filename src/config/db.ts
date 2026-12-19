import { type Db, MongoClient } from "mongodb";

let clientPromise: Promise<MongoClient> | null = null;
let db: Db | null = null;
let ready: Promise<Db> | null = null;

function ensureIndexes(database: Db) {
  const c = (name: string) => database.collection(name);
  return Promise.all([
    c("categories").createIndex({ slug: 1 }, { unique: true }),
    // views per work per day, for "Trending now"; each day's count removes itself after five weeks
    c("listingViews").createIndex({ day: 1 }, { expireAfterSeconds: 35 * 24 * 60 * 60 }),
    c("listings").createIndex({ status: 1, createdAt: -1 }),
    c("listings").createIndex({ sellerId: 1, createdAt: -1 }),
    c("listings").createIndex({ categoryId: 1, status: 1, price: 1 }),
    c("listings").createIndex({ title: "text", description: "text", medium: "text" }),
    c("orders").createIndex({ buyerId: 1, createdAt: -1 }),
    c("orders").createIndex({ sellerId: 1, createdAt: -1 }),
    c("orders").createIndex({ listingId: 1, status: 1 }),
    c("payments").createIndex({ transactionId: 1 }, { unique: true }),
    c("payments").createIndex({ orderId: 1 }),
    c("reviews").createIndex({ orderId: 1 }, { unique: true }),
    c("reviews").createIndex({ sellerId: 1, createdAt: -1 }),
    c("sellerApplications").createIndex({ userId: 1, createdAt: -1 }),
    c("sellerApplications").createIndex({ status: 1, createdAt: -1 }),
    c("notifications").createIndex({ userId: 1, createdAt: -1 }),
    c("follows").createIndex({ followerId: 1, followingId: 1 }, { unique: true }),
    c("posts").createIndex({ authorId: 1, createdAt: -1 }),
    c("comments").createIndex({ targetType: 1, targetId: 1, createdAt: 1 }),
    c("appreciations").createIndex({ userId: 1, targetType: 1, targetId: 1 }, { unique: true }),
    c("shows").createIndex({ opensAt: -1 }),
    c("shows").createIndex({ curatorId: 1, createdAt: -1 }),
    c("showReminders").createIndex({ showId: 1, userId: 1 }, { unique: true }),
    c("conversations").createIndex({ key: 1 }, { unique: true }),
    c("conversations").createIndex({ "participants.userId": 1, lastMessageAt: -1 }),
    c("messages").createIndex({ conversationId: 1, seq: 1 }, { unique: true }),
    c("messages").createIndex({ senderId: 1, clientId: 1 }, { unique: true }),
    c("reports").createIndex({ status: 1, createdAt: -1 }),
    c("user").createIndex({ kind: 1, "members.userId": 1 }),
    c("studioInvites").createIndex({ studioId: 1, userId: 1 }, { unique: true }),
    c("studioInvites").createIndex({ userId: 1, createdAt: -1 }),
    c("newsletter").createIndex({ email: 1 }, { unique: true }),
    c("auditLog").createIndex({ at: -1 }),
  ]);
}

export function connectDB() {
  ready ??= (async () => {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("MONGODB_URI is not set");
    clientPromise ??= new MongoClient(uri, { maxPoolSize: 10, minPoolSize: 0, maxIdleTimeMS: 30_000 }).connect();
    const client = await clientPromise;
    const database = client.db(process.env.DB_NAME ?? "khayal_dev");
    await ensureIndexes(database);
    db = database;
    console.log(`MongoDB connected (${database.databaseName})`);
    return database;
  })().catch((error) => {
    clientPromise = null;
    ready = null;
    throw error;
  });
  return ready;
}

export function getDB() {
  if (!db) throw new Error("Database is not connected yet");
  return db;
}

export async function getClient() {
  await connectDB();
  return clientPromise!;
}

export async function closeDB() {
  if (clientPromise) await (await clientPromise).close();
  clientPromise = null;
  ready = null;
  db = null;
}
