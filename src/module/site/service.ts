import { getDB } from "../../config/db.js";
import type { Filter } from "mongodb";
import type { UserDoc } from "../../types/index.js";
import { DEMO_EMAILS } from "../../utils/demo.js";
import { userModel } from "../user/model.js";
import { type SiteMode, saveSiteMode } from "./model.js";

const SAMPLE_EMAIL = /@sample\.khayal\.art$/;
const users = () => getDB().collection<UserDoc>("user");

// Every sample account: the sample artists, studios and collectors, and the three shared demo accounts.
const sampleAccounts: Filter<UserDoc> = { $or: [{ email: SAMPLE_EMAIL }, { email: { $in: [...DEMO_EMAILS] } }, { seed: true }], role: { $ne: "admin" as const } };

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
    await db.collection("shows").updateMany({ seed: true, published: true }, { $set: { published: false, sampleHidden: true } });
    await db.collection("reviews").updateMany({ seed: true, isHidden: { $ne: true } }, { $set: { isHidden: true, sampleHidden: true } });
  } else {
    for (const user of await users().find({ sampleHidden: true }).toArray()) {
      await users().updateOne({ _id: user._id }, { $unset: { sampleHidden: 1 } });
      await userModel.setBanned(user._id, false);
      accounts++;
    }
    await db.collection("shows").updateMany({ sampleHidden: true }, { $set: { published: true }, $unset: { sampleHidden: 1 } });
    await db.collection("reviews").updateMany({ sampleHidden: true }, { $set: { isHidden: false }, $unset: { sampleHidden: 1 } });
  }
  await saveSiteMode(mode);
  return { mode, accounts };
}
