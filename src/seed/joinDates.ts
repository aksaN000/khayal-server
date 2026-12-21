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
  // a studio's owner is there from the start, and joining a studio is something a person does after joining Khayal
  for (const studio of await db.collection("user").find({ kind: "studio", "members.0": { $exists: true } }, { projection: { ownerId: 1, members: 1, createdAt: 1 } }).toArray()) {
    const members = (studio.members ?? []) as { userId: unknown; joinedAt?: Date }[];
    const times = members.map((m) => m.joinedAt).filter((at): at is Date => at instanceof Date);
    const first = times.length ? new Date(Math.min(...times.map((at) => at.getTime()))) : null;
    const owner = members.findIndex((m) => String(m.userId) === String(studio.ownerId));
    if (first && owner >= 0 && members[owner].joinedAt instanceof Date && members[owner].joinedAt! > first) {
      await db.collection("user").updateOne({ _id: studio._id }, { $set: { [`members.${owner}.joinedAt`]: first } });
      members[owner].joinedAt = first;
    }
    if (first && studio.createdAt instanceof Date && first < studio.createdAt) await db.collection("user").updateOne({ _id: studio._id }, { $set: { createdAt: first } });
    for (const member of members) note(member.userId, member.joinedAt);
  }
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
