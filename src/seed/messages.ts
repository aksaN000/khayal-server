import { createHash } from "node:crypto";
import { type Db, ObjectId } from "mongodb";
import type { ConversationDoc, ListingDoc, MessageDoc, MessageWork, UserDoc } from "../types/index.js";
import { customPieceId } from "./customPieces.js";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const stableId = (value: string) => new ObjectId(createHash("sha256").update(value).digest("hex").slice(0, 24));

// custom: the key of a sample custom piece offered in that message; photos: pictures sent with it
type Photo = { url: string; thumb: string };
// by: the email of the studio member who wrote a studio's line, so the reply is signed with their name
type Line = { from: 0 | 1; text: string; ago: number; work?: boolean; custom?: string; photos?: Photo[]; by?: string };

const MEDIA = "https://aksan000.github.io/khayal-media/art";
// a free-to-use studio photo from the sample posts, or a public-domain work from the catalogue (both on the Image credits page)
const studioPhoto = (slug: string): Photo => ({ url: `${MEDIA}/community/${slug}.webp`, thumb: `${MEDIA}/community/sm/${slug}.webp` });
const catalogPhoto = (key: string): Photo => ({ url: `${MEDIA}/${key}.webp`, thumb: `${MEDIA}/sm/${key}.webp` });
type SampleThread = { key: string; people: [string, string]; workOf?: 0 | 1; readBy: [boolean, boolean]; lines: Line[] };

const THREADS: SampleThread[] = [
  {
    key: "demo-nadia",
    people: ["demo.user@khayal.art", "demo.nadia@khayal.art"],
    workOf: 1,
    readBy: [false, true],
    lines: [
      { from: 0, ago: 25 * DAY, text: "Custom piece request\nWhat I would like: Our balcony garden in Dhanmondi, the bougainvillea in the afternoon. My mother looks after it and I would like to give her a painting of it.\nSize: About A4\nBudget: 7,000 taka" },
      { from: 1, ago: 25 * DAY - 3 * HOUR, text: "What a lovely present. Tell me about the balcony: what grows there, and how the light falls in the afternoon. A4 in watercolour is 7,500 taka, and it takes me about three weeks." },
      { from: 0, ago: 24 * DAY, text: "Pink bougainvillea over the railing, two pots of tulsi and a small lemon tree. In the afternoon the sun comes in low from the left and everything turns gold. 7,500 is fine, please go ahead." },
      { from: 1, ago: 24 * DAY - 2 * HOUR, text: "That is all I need. I will start next week." },
      { from: 1, ago: 14 * DAY, photos: [studioPhoto("palette-rainbow")], text: "Started today. This is the palette for the bougainvillea; the pinks took a while." },
      { from: 1, ago: 3 * DAY, custom: "nusrat", text: "I made this for you, Nusrat. It is kept for you alone; you can collect it from here." },
      { from: 0, ago: 2 * DAY + 3 * HOUR, work: true, text: "Hello Nadia, I keep coming back to this one. Is the colour on the print as soft as it looks on screen?" },
      { from: 1, ago: 2 * DAY + HOUR, text: "Hello Nusrat, thank you for looking so closely. It is a little warmer on paper. I print on cotton rag, which drinks the colour, and then I add a thin wash by hand at the edges." },
      { from: 0, ago: 2 * DAY + 40 * MINUTE, text: "That sounds lovely. I would like to wait until next month, is that all right?" },
      { from: 1, ago: 5 * HOUR, text: "Of course, there is no hurry at all. If you like, I can send you a photo of it by the window in daylight so you can see the real colour." },
    ],
  },
  {
    key: "custom-mehjabin",
    people: ["mehjabin.collector@sample.khayal.art", "demo.nadia@khayal.art"],
    readBy: [true, true],
    lines: [
      { from: 0, ago: 34 * DAY, text: "Custom piece request\nWhat I would like: My grandmother's house in Bogura, with the mango tree in front. The house is gone now; I have one old photo of the tree.\nSize: About A4\nBudget: 8,000 taka\nNeeded by: before my mother's birthday, in about five weeks" },
      { from: 1, ago: 34 * DAY - 4 * HOUR, text: "I would be honoured to paint it. Please send the photo here. A4 in watercolour is 8,500 taka, and I can start this week, so it will be ready well before her birthday." },
      { from: 0, ago: 33 * DAY, photos: [catalogPhoto("cma-157108")], text: "This is the only photo we have, of the tree when it was young. The house stood just behind it. 8,500 is fine." },
      { from: 1, ago: 32 * DAY, text: "That is enough to begin; tell me about the house as you remember it. The colour of the walls, the roof, the door." },
      { from: 0, ago: 32 * DAY - 5 * HOUR, text: "Whitewashed walls gone grey with the rains, a tin roof painted green, and a blue wooden door that was always open." },
      { from: 1, ago: 24 * DAY, photos: [studioPhoto("palette-mixing")], text: "I have started. The tree took two tries; this is the green I settled on. I am keeping the late afternoon light from your photo." },
      { from: 1, ago: 12 * DAY, custom: "mehjabin", text: "I made this for you, Mehjabin. It is kept for you alone; you can collect it from here." },
      { from: 0, ago: 11 * DAY, text: "Collected. I cannot believe how close it is to the photos." },
      { from: 0, ago: 6 * DAY, text: "It arrived today. My mother cried when she saw the tree. Thank you, Nadia." },
      { from: 1, ago: 6 * DAY - 2 * HOUR, text: "Thank you for trusting me with it. Give her my best wishes for her birthday." },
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
      { from: 0, ago: 9 * DAY - 3 * HOUR, by: "arif.applicant@sample.khayal.art", text: "A thin natural wood frame with a wide white mat suits it best. The paper is warm, so a pure white mat makes the ink look darker and calmer." },
      { from: 1, ago: 8 * DAY, text: "Perfect, that is what I will do." },
    ],
  },
];

async function customWork(db: Db, key: string): Promise<MessageWork | null> {
  const piece = await db.collection<ListingDoc>("listings").findOne({ _id: customPieceId(key) }, { projection: { title: 1, images: 1, sellerId: 1 } });
  return piece ? { _id: piece._id, title: piece.title, image: piece.images[0]?.thumb ?? piece.images[0]?.url ?? "", sellerId: piece.sellerId } : null;
}

export async function seedMessages(db: Db, now: number) {
  const users = db.collection<UserDoc>("user");
  const signer = async (email: string) => {
    const person = await users.findOne({ email }, { projection: { name: 1 } });
    return person ? { id: person._id, name: person.name } : undefined;
  };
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
    const docs = await Promise.all(thread.lines.map(async (line, index) => ({
      _id: stableId(`message:${thread.key}:${index}`),
      conversationId,
      seq: index + 1,
      senderId: ids[line.from],
      clientId: `seed-${thread.key}-${index}`,
      text: line.text,
      work: line.custom ? await customWork(db, line.custom) : line.work ? work : null,
      images: line.photos ?? [],
      ...(line.by ? { sentBy: await signer(line.by) } : {}),
      createdAt: new Date(now - line.ago),
      seed: true,
    })));
    const last = docs.at(-1)!;
    const lastSeq = docs.length;
    const readUpTo = (who: 0 | 1) => (thread.readBy[who] ? lastSeq : Math.max(...docs.filter((doc) => doc.senderId.equals(ids[who])).map((doc) => doc.seq), 0));
    // visitors may have added to a demo conversation since the last seed; it starts clean
    await messages.deleteMany({ conversationId });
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
