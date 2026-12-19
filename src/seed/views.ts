import { createHash } from "node:crypto";
import type { Db, ObjectId } from "mongodb";

const DAY = 24 * 60 * 60 * 1000;
const pick = (value: string, salt: string, modulo: number) => parseInt(createHash("md5").update(`${salt}:${value}`).digest("hex").slice(0, 8), 16) % modulo;

// A week of daily views for the sample works, so "Trending now" has a week to rank: most works get a few looks a day,
// about one in fourteen is having a moment, and the work of the week (on the home page all week) gets the most.
export async function seedWeekViews(db: Db, now: number) {
  const views = db.collection("listingViews");
  await views.deleteMany({ seed: true });
  const pickId = (await db.collection<{ _id: string; listingId: ObjectId }>("meta").findOne({ _id: "work-of-the-week" }))?.listingId;
  const works = await db.collection("listings").find({ seed: true, status: "approved", customFor: null }, { projection: { _id: 1 } }).toArray();
  const rows = [];
  for (const { _id } of works) {
    const key = String(_id);
    const moment = pick(key, "trend", 14) === 0;
    const featured = pickId?.equals(_id);
    for (let d = 0; d < 7; d++) {
      const n = pick(key, `day-${d}`, 5) + (moment ? 8 + pick(key, `moment-${d}`, 12) : 0) + (featured ? 30 + pick(key, `week-${d}`, 10) : 0);
      if (n > 0) rows.push({ listingId: _id, day: new Date(now - d * DAY), n, seed: true });
    }
  }
  if (rows.length) await views.insertMany(rows);
  return rows.length;
}
