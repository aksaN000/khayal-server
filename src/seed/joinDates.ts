import type { Db } from "mongodb";

const DAY = 24 * 60 * 60 * 1000;

// Sample accounts are created when the seed runs, but their orders, posts and works are dated months back.
// Each account's join date moves to a week before the first thing it did, so no profile says
// "on Khayal since December" above an order from September.
export async function alignJoinDates(db: Db) {
  const firsts = new Map<string, Date>();
  const note = (id: unknown, at: unknown) => {
    if (!id || !(at instanceof Date)) return;
    const key = String(id);
    const seen = firsts.get(key);
    if (!seen || at < seen) firsts.set(key, at);
  };
  const sources = [
    ["orders", "buyerId"],
    ["orders", "sellerId"],
    ["posts", "authorId"],
    ["listings", "sellerId"],
    ["reviews", "reviewerId"],
    ["comments", "authorId"],
  ] as const;
  for (const [collection, field] of sources) {
    const rows = await db
      .collection(collection)
      .aggregate<{ _id: unknown; at: Date }>([{ $group: { _id: "$" + field, at: { $min: "$createdAt" } } }])
      .toArray();
    for (const row of rows) note(row._id, row.at);
  }
  let moved = 0;
  for (const user of await db.collection("user").find({}, { projection: { createdAt: 1 } }).toArray()) {
    const first = firsts.get(String(user._id));
    if (first && user.createdAt instanceof Date && first < user.createdAt) {
      await db.collection("user").updateOne({ _id: user._id }, { $set: { createdAt: new Date(first.getTime() - 7 * DAY) } });
      moved++;
    }
  }
  return moved;
}
