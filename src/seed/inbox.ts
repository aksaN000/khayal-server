import { createHash } from "node:crypto";
import { type Db, ObjectId } from "mongodb";
import type { SellerApplicationDoc, UserDoc } from "../types/index.js";
import type { ContactMessage } from "../module/contact/model.js";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const stableId = (value: string) => new ObjectId(createHash("sha256").update(value).digest("hex").slice(0, 24));

type SampleApplicant = {
  key: string;
  name: string;
  city: string;
  businessName: string;
  businessDescription: string;
  portfolioUrl: string | null;
  status: "pending" | "rejected";
  rejectionReason?: string;
  daysAgo: number;
};

const APPLICANTS: SampleApplicant[] = [
  {
    key: "mitu",
    name: "Mitu Sarkar",
    city: "Khulna",
    businessName: "Golpata Ink",
    businessDescription:
      "Pen and ink studies of the Sundarbans edge: golpata roofs, boats drying on mud banks, and the light just before the tide turns. I print small runs on cotton paper and sign each one.",
    portfolioUrl: "https://example.com/golpata-ink",
    status: "pending",
    daysAgo: 3,
  },
  {
    key: "arif",
    name: "Arif Hossain",
    city: "Sylhet",
    businessName: "Tea Garden Watercolours",
    businessDescription:
      "Loose watercolours painted on site in the tea gardens around Srimangal. Originals only, each one finished in a single sitting.",
    portfolioUrl: null,
    status: "pending",
    daysAgo: 1,
  },
  {
    key: "rafi",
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
    email: "farhana.sample@sample.khayal.art",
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
          sellerStatus: sample.status,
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
          applicant: { name: sample.name, email, image: null },
          businessName: sample.businessName,
          businessDescription: sample.businessDescription,
          nidOrDocument: `Sample, ends ${String(4021 + index * 317).slice(-4)}`,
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

  return { applications: APPLICANTS.length, messages: MESSAGES.length };
}
