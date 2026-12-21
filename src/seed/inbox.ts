import { createHash } from "node:crypto";
import { type Db, ObjectId } from "mongodb";
import type { SellerApplicationDoc, UserDoc } from "../types/index.js";
import type { ContactMessage } from "../module/contact/model.js";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const stableId = (value: string) => new ObjectId(createHash("sha256").update(value).digest("hex").slice(0, 24));

type SampleApplicant = {
  key: string;
  type: "verify" | "shop";
  name: string;
  city: string;
  businessName: string | null;
  businessDescription: string;
  portfolioUrl: string | null;
  status: "pending" | "rejected";
  rejectionReason?: string;
  daysAgo: number;
};

const APPLICANTS: SampleApplicant[] = [
  {
    key: "farhana",
    type: "verify",
    name: "Farhana Akter",
    city: "Barishal",
    businessName: null,
    businessDescription:
      "I teach at a girls' school and draw on weekends: river boats, the Sunday market, my students bent over their slates. Ink and a little watercolour. I do not want to sell, I only want people to know the drawings I share are my own.",
    portfolioUrl: null,
    status: "pending",
    daysAgo: 2,
  },
  {
    key: "mitu",
    type: "shop",
    name: "Mitu Sarkar",
    city: "Khulna",
    businessName: null,
    businessDescription:
      "Pen and ink studies of the Sundarbans edge: golpata roofs, boats drying on mud banks, and the light just before the tide turns. I print small runs on cotton paper and sign each one.",
    portfolioUrl: "https://example.com/golpata-ink",
    status: "pending",
    daysAgo: 3,
  },
  {
    key: "arif",
    type: "shop",
    name: "Arif Hossain",
    city: "Sylhet",
    businessName: null,
    businessDescription:
      "Loose watercolours painted on site in the tea gardens around Srimangal. Originals only, each one finished in a single sitting.",
    portfolioUrl: null,
    status: "pending",
    daysAgo: 1,
  },
  {
    key: "rafi",
    type: "shop",
    name: "Rafi Ahmed",
    city: "Dhaka",
    businessName: "Rafi Prints",
    businessDescription: "Posters and prints.",
    portfolioUrl: null,
    status: "rejected",
    rejectionReason: "Please add photos of your own work in progress and a few lines about how you make your prints",
    daysAgo: 9,
  },
];

const MESSAGES: (Omit<ContactMessage, "createdAt"> & { hoursAgo: number })[] = [
  {
    name: "Farhana Akter",
    email: "farhana.applicant@sample.khayal.art",
    topic: "A work or a print",
    message: "Is the Kantha quilt print available in a larger size? I would like it for a wall about two metres wide.",
    status: "new",
    hoursAgo: 5,
  },
  {
    name: "Imran Kabir",
    email: "imran.sample@sample.khayal.art",
    topic: "Becoming an artist on Khayal",
    message: "I paint with natural pigments from clay and turmeric. Can I apply if I only have six finished pieces so far?",
    status: "new",
    hoursAgo: 26,
  },
  {
    name: "Sadia Islam",
    email: "sadia.sample@sample.khayal.art",
    topic: "An order or delivery",
    message: "Do you deliver framed prints outside Dhaka? I live in Rangpur.",
    status: "read",
    hoursAgo: 4 * 24,
  },
  {
    name: "Tanvir Alam",
    email: "tanvir.sample@sample.khayal.art",
    topic: "Something else",
    message: "Thank you for the credits page. It helped my students find the museums that hold the originals.",
    status: "read",
    hoursAgo: 11 * 24,
  },
];

export async function seedInbox(db: Db, proofImages: string[], now: number) {
  const users = db.collection<UserDoc>("user");
  const applications = db.collection<SellerApplicationDoc>("sellerApplications");
  const messages = db.collection<ContactMessage & { seed?: boolean }>("contactMessages");

  for (const [index, sample] of APPLICANTS.entries()) {
    const userId = stableId(`applicant:${sample.key}`);
    const email = `${sample.key}.applicant@sample.khayal.art`;
    const createdAt = new Date(now - sample.daysAgo * DAY);
    await users.updateOne(
      { _id: userId },
      {
        $set: {
          name: sample.name,
          email,
          city: sample.city,
          image: null,
          role: "user",
          sellerStatus: sample.type === "shop" ? sample.status : null,
          makesArt: true,
          bio: sample.businessDescription,
          businessName: null,
          isBanned: false,
          seed: true,
          updatedAt: createdAt,
        },
        $setOnInsert: { createdAt: new Date(now - (sample.daysAgo + 20) * DAY), emailVerified: false, followerCount: 0, followingCount: 0 },
      },
      { upsert: true },
    );
    await applications.updateOne(
      { _id: stableId(`application:${sample.key}`) },
      {
        $set: {
          userId,
          type: sample.type,
          applicant: { name: sample.name, email, image: null },
          businessName: sample.businessName,
          businessDescription: sample.businessDescription,
          // decided applications no longer keep the ID, as real ones do
          nidOrDocument: sample.status === "pending" ? `Sample, ends ${String(4021 + index * 317).slice(-4)}` : null,
          idChecked: sample.status !== "pending",
          authorshipProof: proofImages.slice(index * 2, index * 2 + 2),
          portfolioUrl: sample.portfolioUrl,
          status: sample.status,
          rejectionReason: sample.rejectionReason ?? null,
          reviewedBy: null,
          reviewedAt: sample.status === "rejected" ? new Date(createdAt.getTime() + DAY) : null,
          seed: true,
          createdAt,
        },
      },
      { upsert: true },
    );
  }

  const hobbyist = await users.findOne({ email: "shuvo.collector@sample.khayal.art" });
  if (hobbyist) {
    const createdAt = new Date(now - 12 * DAY);
    await users.updateOne(
      { _id: hobbyist._id },
      { $set: { makesArt: true, artistVerified: true, bio: "Pencil and ink, mostly on the bus home from work. I draw for the joy of it, not to sell." } },
    );
    await applications.updateOne(
      { _id: stableId("application:shuvo") },
      {
        $set: {
          userId: hobbyist._id,
          type: "verify",
          applicant: { name: hobbyist.name, email: hobbyist.email, image: hobbyist.image ?? null },
          businessName: null,
          businessDescription: "Sketchbook drawings of the tea hills and rainy streets around Sylhet. Pencil and ink, mostly done on the bus home from work. Not for sale, only for sharing.",
          nidOrDocument: null,
          idChecked: true,
          authorshipProof: proofImages.slice(8, 10),
          portfolioUrl: null,
          status: "approved",
          rejectionReason: null,
          reviewedBy: null,
          reviewedAt: new Date(createdAt.getTime() + DAY),
          seed: true,
          createdAt,
        },
      },
      { upsert: true },
    );
  }

  const keep = MESSAGES.map((sample) => stableId(`message:${sample.email}`));
  await messages.deleteMany({ seed: true, _id: { $nin: keep as never[] } });
  for (const sample of MESSAGES) {
    const { hoursAgo, ...doc } = sample;
    await messages.updateOne(
      { _id: stableId(`message:${sample.email}`) as never },
      { $set: { ...doc, seed: true, createdAt: new Date(now - hoursAgo * HOUR) } },
      { upsert: true },
    );
  }

  // a few readers on the letters list, so the admin list has something to show in the demo
  const letters = db.collection("newsletter");
  for (const [index, name] of ["reader.dhaka", "reader.sylhet", "reader.khulna", "reader.rajshahi", "reader.chattogram"].entries()) {
    await letters.updateOne({ email: `${name}@sample.khayal.art` }, { $set: { email: `${name}@sample.khayal.art`, seed: true, createdAt: new Date(now - (index * 5 + 2) * DAY) } }, { upsert: true });
  }

  return { applications: APPLICANTS.length, messages: MESSAGES.length };
}
