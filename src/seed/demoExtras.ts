import type { Db } from "mongodb";
import type { UserDoc } from "../types/index.js";

// Nadia takes commissions, and prints some of Nodi Print Studio's editions as its printmaker.
export async function seedDemoExtras(db: Db) {
  const users = db.collection<UserDoc>("user");
  const nadia = await users.findOne({ email: "demo.nadia@khayal.art" });
  const nodi = await users.findOne({ email: "nodi.studio@sample.khayal.art" });
  if (!nadia || !nodi) return 0;
  await users.updateOne({ _id: nadia._id }, { $set: { commissions: { open: true, note: "I paint watercolours of your home, your garden or a river you love. Pieces can be as large as A3 (about 30 x 42 cm). Prices start at 6,000 taka, and a piece takes about three weeks." } } });
  const prints = await db.collection("listings").find({ sellerId: nodi._id, kind: "print", status: { $in: ["approved", "sold"] } }, { projection: { _id: 1 } }).sort({ _id: 1 }).limit(3).toArray();
  await db.collection("listings").updateMany({ _id: { $in: prints.map((p) => p._id) } }, { $set: { credit: { userId: nadia._id, name: nadia.name } } });
  return prints.length;
}
