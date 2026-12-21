import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import { DEMO_EMAILS } from "../../utils/demo.js";

const CLOCK = "sample-clock";

const DATE_FIELDS: Record<string, string[]> = {
  posts: ["createdAt", "updatedAt", "editedAt"],
  comments: ["createdAt"],
  appreciations: ["createdAt"],
  follows: ["createdAt"],
  notifications: ["createdAt"],
  orders: ["createdAt", "updatedAt", "paidAt", "shippedAt", "deliveredAt", "holdUntil"],
  payments: ["createdAt", "updatedAt"],
  reviews: ["createdAt", "updatedAt"],
  listings: ["createdAt", "updatedAt", "approvedAt", "featuredAt"],
  sellerApplications: ["createdAt", "reviewedAt"],
  contactMessages: ["createdAt"],
  user: ["createdAt", "updatedAt"],
  reports: ["createdAt", "resolvedAt"],
  shows: ["createdAt", "updatedAt", "opensAt", "closesAt", "receptionAt", "remindersSentAt"],
  conversations: ["createdAt", "lastMessageAt", "lastMessage.at"],
  messages: ["createdAt"],
  newsletter: ["createdAt"],
  listingViews: ["day"],
};

const shift = (path: string, delta: number) => ({ $cond: [{ $eq: [{ $type: path }, "date"] }, { $add: [path, delta] }, path] });

const shiftArray = (field: string, delta: number) => ({
  $cond: [
    { $isArray: `$${field}` },
    { $map: { input: `$${field}`, as: "item", in: { $mergeObjects: ["$$item", { at: shift("$$item.at", delta) }] } } },
    `$${field}`,
  ],
});

async function shiftSampleDates(now: Date) {
  const db = getDB();
  const meta = db.collection<{ _id: string; at: Date }>("meta");
  const clock = await meta.findOne({ _id: CLOCK });
  if (!clock) {
    await meta.insertOne({ _id: CLOCK, at: now });
    return 0;
  }
  // whole hours only, so seeded times such as a 5 pm reception stay on the hour; the rest carries to the next run
  const delta = Math.floor((now.getTime() - clock.at.getTime()) / (60 * 60 * 1000)) * 60 * 60 * 1000;
  if (delta < 60 * 60 * 1000) return 0;

  for (const [name, fields] of Object.entries(DATE_FIELDS)) {
    const set: Record<string, unknown> = Object.fromEntries(fields.map((field) => [field, shift(`$${field}`, delta)]));
    if (name === "orders") {
      set.timeline = shiftArray("timeline", delta);
      set.problem = {
        $cond: [
          { $eq: [{ $type: "$problem" }, "object"] },
          {
            $mergeObjects: [
              "$problem",
              {
                reportedAt: shift("$problem.reportedAt", delta),
                repliedAt: shift("$problem.repliedAt", delta),
                decision: { $cond: [{ $eq: [{ $type: "$problem.decision" }, "object"] }, { $mergeObjects: ["$problem.decision", { decidedAt: shift("$problem.decision.decidedAt", delta) }] }, "$problem.decision"] },
              },
            ],
          },
          "$problem",
        ],
      };
    }
    if (name === "payments") set.refunds = shiftArray("refunds", delta);
    await db.collection(name).updateMany({ seed: true }, [{ $set: set }]);
  }
  await meta.updateOne({ _id: CLOCK }, { $set: { at: new Date(clock.at.getTime() + delta) } });
  return Math.round(delta / (60 * 60 * 1000));
}

async function resetDemoConversations() {
  const db = getDB();
  const demoIds = await db.collection("user").distinct("_id", { email: { $in: [...DEMO_EMAILS] } });
  if (demoIds.length === 0) return 0;
  const conversations = db.collection("conversations");
  const messages = db.collection("messages");
  let reset = 0;
  for (const conversation of await conversations.find({ "participants.userId": { $in: demoIds } }).toArray()) {
    if (!conversation.seed) {
      await Promise.all([messages.deleteMany({ conversationId: conversation._id }), conversations.deleteOne({ _id: conversation._id })]);
      reset++;
      continue;
    }
    await messages.deleteMany({ conversationId: conversation._id, seed: { $ne: true } });
    const last = await messages.find({ conversationId: conversation._id }).sort({ seq: -1 }).limit(1).next();
    if (!last) continue;
    await conversations.updateOne(
      { _id: conversation._id },
      {
        $set: {
          lastSeq: last.seq,
          lastMessage: { text: last.text, senderId: last.senderId, at: last.createdAt },
          lastMessageAt: last.createdAt,
          participants: conversation.seedParticipants ?? conversation.participants,
        },
      },
    );
    reset++;
  }
  await dropDeadMessageNotes();
  return reset;
}

// a visitor's chat is gone after the reset, so its "wrote to you" notes would open "conversation not found"
async function dropDeadMessageNotes() {
  const db = getDB();
  const notes = await db.collection("notifications").find({ link: /[?&]c=[a-f\d]{24}/ }, { projection: { link: 1 } }).toArray();
  const linked = [...new Set(notes.map((note) => String(note.link).match(/c=([a-f\d]{24})/)![1]))];
  const existing = new Set((await db.collection("conversations").distinct("_id", { _id: { $in: linked.map((id) => ObjectId.createFromHexString(id)) } })).map(String));
  const dead = notes.filter((note) => !existing.has(String(note.link).match(/c=([a-f\d]{24})/)![1])).map((note) => note._id);
  if (dead.length) await db.collection("notifications").deleteMany({ _id: { $in: dead } });
  return dead.length;
}

export const maintenanceModel = { shiftSampleDates, resetDemoConversations };
