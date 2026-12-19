import { getDB } from "../../config/db.js";
import type { Filter } from "mongodb";
import type { UserDoc } from "../../types/index.js";
import { DEMO_EMAILS } from "../../utils/demo.js";
import { userModel } from "../user/model.js";
import { type SiteMode, saveSiteMode } from "./model.js";
import { seedWeekViews } from "../../seed/views.js";

const SAMPLE_EMAIL = /@sample\.khayal\.art$/;
const users = () => getDB().collection<UserDoc>("user");

// Every sample account: the sample artists, studios and collectors, and the three shared demo accounts.
const sampleAccounts: Filter<UserDoc> = { $or: [{ email: SAMPLE_EMAIL }, { email: { $in: [...DEMO_EMAILS] } }, { seed: true }], role: { $ne: "admin" as const } };

// Records sample accounts made after the sample data was seeded, such as a visitor's demo order or
// application. They are not marked seed, so Live marks them to keep them out of the admin numbers.
async function markSampleRecords(mark: boolean) {
  const db = getDB();
  const update = mark ? { $set: { sampleRecord: true } } : { $unset: { sampleRecord: 1 } };
  if (!mark) {
    await Promise.all(["listings", "orders", "payments", "sellerApplications", "reports", "contactMessages", "reviews", "shows"].map((name) => db.collection(name).updateMany({ sampleRecord: true }, update)));
    return;
  }
  const accounts = await users().find(sampleAccounts, { projection: { _id: 1, email: 1 } }).toArray();
  const ids = accounts.map((a) => a._id);
  const emails = accounts.map((a) => a.email);
  const fresh = { seed: { $ne: true } };
  await Promise.all([
    db.collection("listings").updateMany({ ...fresh, sellerId: { $in: ids } }, update),
    db.collection("orders").updateMany({ ...fresh, $or: [{ buyerId: { $in: ids } }, { sellerId: { $in: ids } }] }, update),
    db.collection("payments").updateMany({ ...fresh, $or: [{ buyerId: { $in: ids } }, { sellerId: { $in: ids } }] }, update),
    db.collection("sellerApplications").updateMany({ ...fresh, userId: { $in: ids } }, update),
    db.collection("reports").updateMany({ ...fresh, reporterId: { $in: ids } }, update),
    db.collection("contactMessages").updateMany({ ...fresh, email: { $in: emails } }, update),
    db.collection("reviews").updateMany({ ...fresh, reviewerId: { $in: ids } }, update),
    db.collection("shows").updateMany({ ...fresh, curatorId: { $in: ids } }, update),
  ]);
}

// Live hides all sample content with the site's own suspension rules, marking what it hid so Demo can bring
// back exactly that and nothing an admin suspended for real.
export async function applySiteMode(mode: SiteMode) {
  const db = getDB();
  let accounts = 0;
  if (mode === "live") {
    for (const user of await users().find({ ...sampleAccounts, isBanned: { $ne: true } }).toArray()) {
      await users().updateOne({ _id: user._id }, { $set: { sampleHidden: true } });
      await userModel.setBanned(user._id, true);
      accounts++;
    }
    await db.collection("shows").updateMany({ seed: true, published: true }, { $set: { published: false, status: "draft", sampleHidden: true } });
    await db.collection("reviews").updateMany({ seed: true, isHidden: { $ne: true } }, { $set: { isHidden: true, sampleHidden: true } });
    await markSampleRecords(true);
  } else {
    for (const user of await users().find({ sampleHidden: true }).toArray()) {
      await users().updateOne({ _id: user._id }, { $unset: { sampleHidden: 1 } });
      await userModel.setBanned(user._id, false);
      accounts++;
    }
    await db.collection("shows").updateMany({ sampleHidden: true }, { $set: { published: true, status: "published" }, $unset: { sampleHidden: 1 } });
    await db.collection("reviews").updateMany({ sampleHidden: true }, { $set: { isHidden: false }, $unset: { sampleHidden: 1 } });
    await markSampleRecords(false);
    // a long Live stretch lets the sample week of views run out; Demo starts with a fresh one
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    if (!(await db.collection("listingViews").countDocuments({ seed: true, day: { $gte: weekAgo } }, { limit: 1 }))) await seedWeekViews(db, Date.now());
  }
  await saveSiteMode(mode);
  return { mode, accounts };
}
