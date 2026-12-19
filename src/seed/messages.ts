import { createHash } from "node:crypto";
import { type Db, ObjectId } from "mongodb";
import type { ConversationDoc, ListingDoc, MessageDoc, MessageWork, UserDoc } from "../types/index.js";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const stableId = (value: string) => new ObjectId(createHash("sha256").update(value).digest("hex").slice(0, 24));

type Line = { from: 0 | 1; text: string; ago: number; work?: boolean };
type SampleThread = { key: string; people: [string, string]; workOf?: 0 | 1; readBy: [boolean, boolean]; lines: Line[] };

const THREADS: SampleThread[] = [
  {
    key: "demo-nadia",
    people: ["demo.user@khayal.art", "nadia.artist@sample.khayal.art"],
    workOf: 1,
    readBy: [false, true],
    lines: [
      { from: 0, ago: 2 * DAY + 3 * HOUR, work: true, text: "Hello Nadia, I keep coming back to this one. Is the colour on the print as soft as it looks on screen?" },
      { from: 1, ago: 2 * DAY + HOUR, text: "Hello Nusrat, thank you for looking so closely. It is a little warmer on paper. I print on cotton rag, which drinks the colour, and then I add a thin wash by hand at the edges." },
      { from: 0, ago: 2 * DAY + 40 * MINUTE, text: "That sounds lovely. I would like to wait until next month, is that all right?" },
      { from: 1, ago: 5 * HOUR, text: "Of course, there is no hurry at all. If you like, I can send you a photo of it by the window in daylight so you can see the real colour." },
    ],
  },
  {
    key: "demo-rokeya",
    people: ["demo.user@khayal.art", "rokeya.artist@sample.khayal.art"],
    readBy: [true, true],
    lines: [
      { from: 0, ago: 6 * DAY, text: "Your morning sketchbook pages made my day. Do you draw the garden every single morning?" },
      { from: 1, ago: 6 * DAY - 2 * HOUR, text: "Almost every morning, before the house wakes up. Twenty minutes with tea. Some days it is only one leaf, and that is enough." },
      { from: 0, ago: 5 * DAY, text: "One leaf a day sounds like a good way to live. Thank you for sharing them." },
    ],
  },
  {
    key: "tahmina-tanvir",
    people: ["demo.artist@khayal.art", "tanvir.artist@sample.khayal.art"],
    readBy: [false, true],
    lines: [
      { from: 1, ago: DAY + 6 * HOUR, text: "Apa, I am a fine art student and trying calligraphy for the first time. My lines shake on the long strokes. Is it the nib or is it me?" },
      { from: 0, ago: DAY + 2 * HOUR, text: "It is almost always the breath, not the nib. Pull the long strokes from the shoulder and breathe out as you pull. Start with a broad nib and cheap paper, and fill whole pages with one stroke." },
      { from: 1, ago: 3 * HOUR, text: "I tried it last night with the shoulder. Three pages of one stroke. The last page was much better. Thank you!" },
    ],
  },
  {
    key: "tahmina-mehjabin",
    people: ["rong.studio@sample.khayal.art", "mehjabin.collector@sample.khayal.art"],
    workOf: 0,
    readBy: [true, true],
    lines: [
      { from: 1, ago: 9 * DAY, work: true, text: "If I collect this one unframed, what kind of frame would you suggest?" },
      { from: 0, ago: 9 * DAY - 3 * HOUR, text: "A thin natural wood frame with a wide white mat suits it best. The paper is warm, so a pure white mat makes the ink look darker and calmer." },
      { from: 1, ago: 8 * DAY, text: "Perfect, that is what I will do." },
    ],
  },
];

export async function seedMessages(db: Db, now: number) {
  const users = db.collection<UserDoc>("user");
  const conversations = db.collection<ConversationDoc & { seed?: boolean; seedParticipants?: ConversationDoc["participants"] }>("conversations");
  const messages = db.collection<MessageDoc & { seed?: boolean }>("messages");
  await messages.deleteMany({ seed: true });
  await conversations.deleteMany({ seed: true });

  let count = 0;
  for (const thread of THREADS) {
    const people = await Promise.all(thread.people.map((email) => users.findOne({ email }, { projection: { _id: 1 } })));
    if (!people[0] || !people[1]) continue;
    const ids = [people[0]._id, people[1]._id] as const;
    const key = [String(ids[0]), String(ids[1])].sort().join(":");
    if (await conversations.findOne({ key })) continue;

    let work: MessageWork | null = null;
    if (thread.workOf !== undefined) {
      const listing = await db
        .collection<ListingDoc>("listings")
        .findOne({ sellerId: ids[thread.workOf], status: "approved" }, { sort: { views: -1 }, projection: { title: 1, images: 1, sellerId: 1 } });
      if (listing) work = { _id: listing._id, title: listing.title, image: listing.images[0]?.thumb ?? listing.images[0]?.url ?? "", sellerId: listing.sellerId };
    }

    const conversationId = stableId(`conversation:${thread.key}`);
    const docs = thread.lines.map((line, index) => ({
      _id: stableId(`message:${thread.key}:${index}`),
      conversationId,
      seq: index + 1,
      senderId: ids[line.from],
      clientId: `seed-${thread.key}-${index}`,
      text: line.text,
      work: line.work ? work : null,
      createdAt: new Date(now - line.ago),
      seed: true,
    }));
    const last = docs.at(-1)!;
    const lastSeq = docs.length;
    const readUpTo = (who: 0 | 1) => (thread.readBy[who] ? lastSeq : Math.max(...docs.filter((doc) => doc.senderId.equals(ids[who])).map((doc) => doc.seq), 0));
    await messages.insertMany(docs);
    const participants = [
      { userId: ids[0], lastReadSeq: readUpTo(0) },
      { userId: ids[1], lastReadSeq: readUpTo(1) },
    ];
    await conversations.insertOne({
      _id: conversationId,
      key,
      participants,
      seedParticipants: participants,
      lastSeq,
      lastMessage: { text: last.text, senderId: last.senderId, at: last.createdAt },
      lastMessageAt: last.createdAt,
      createdAt: docs[0].createdAt,
      seed: true,
    });
    count++;
  }
  return count;
}
