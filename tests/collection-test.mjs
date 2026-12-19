import { ObjectId } from "mongodb";
import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";

const tag = Date.now();
const E = { a: `t.cola.${tag}@example.com`, b: `t.colb.${tag}@example.com` };

try {
  for (const e of Object.values(E)) await account(e);
  const A = await token(E.a);
  const B = await token(E.b);
  const aId = (await db.collection("user").findOne({ email: E.a }))._id;
  const works = await db.collection("listings").find({ status: "approved", customFor: null, "seller.suspended": { $ne: true } }).limit(3).toArray();

  check("collections need sign in -> 401", (await call("GET", "/collections/mine")).status === 401);
  check("a name is required -> 400", (await call("POST", "/collections", A, { name: "" })).status === 400);
  const made = await call("POST", "/collections", A, { name: "For the hallway", note: "Long and narrow." });
  check("make a private collection", made.status === 201 && made.body.data.public === false && made.body.data.count === 0, JSON.stringify(made.body));
  const id = made.body.data._id;
  const at = (path = "") => `/collections/${id}${path}`;

  check("add a work", (await call("PUT", at(`/works/${works[0]._id}`), A)).status === 200);
  await call("PUT", at(`/works/${works[1]._id}`), A);
  check("adding it twice keeps one", (await call("PUT", at(`/works/${works[0]._id}`), A)).status === 200 && (await db.collection("collections").findOne({ _id: new ObjectId(id) })).workIds.length === 2);
  check("the newest addition comes first", String((await db.collection("collections").findOne({ _id: new ObjectId(id) })).workIds[0]) === String(works[1]._id));
  check("gathered works are saved too", (await db.collection("user").findOne({ _id: aId })).wishlist.some((w) => String(w) === String(works[0]._id)));
  const custom = await db.collection("listings").findOne({ customFor: { $ne: null } });
  if (custom) check("a custom piece cannot be gathered -> 404", (await call("PUT", at(`/works/${custom._id}`), A)).status === 404);
  check("someone else cannot add to it -> 404", (await call("PUT", at(`/works/${works[2]._id}`), B)).status === 404);

  const mine = (await call("GET", `/collections/mine?work=${works[0]._id}`, A)).body.data;
  check("my collections show covers and whether a work is in each", mine[0]?.count === 2 && mine[0].covers.length === 2 && mine[0].hasWork === true);
  check("a private collection is hidden from others -> 404", (await call("GET", at(), B)).status === 404 && (await call("GET", at())).status === 404);
  check("but open to its owner", (await call("GET", at(), A)).body.data?.mine === true);
  check("and not on the profile", (await call("GET", `/collections/of/${aId}`)).body.data.length === 0);

  await call("PATCH", at(), A, { public: true });
  const shown = await call("GET", at());
  check("a public collection is open to anyone, with its works in order", shown.status === 200 && shown.body.data.works.length === 2 && shown.body.data.mine === false && shown.body.data.owner.name);
  check("and listed on the profile", (await call("GET", `/collections/of/${aId}`)).body.data.length === 1);
  await call("POST", `/users/${aId}/block`, B);
  check("not to someone who blocked its owner", (await call("GET", at(), B)).status === 404);
  await call("DELETE", `/users/${aId}/block`, B);
  await db.collection("user").updateOne({ _id: aId }, { $set: { hidden: true } });
  check("not while the owner's profile is hidden", (await call("GET", at())).status === 404);
  await db.collection("user").updateOne({ _id: aId }, { $set: { hidden: false } });

  // a public collection can be reported; once the team hides it, it stays private
  check("a public collection can be reported", (await call("POST", "/reports", B, { targetType: "collection", targetId: id, reason: "abuse" })).status === 201);
  const adminEmail = `t.coladmin.${tag}@example.com`;
  await account(adminEmail);
  await db.collection("user").updateOne({ email: adminEmail }, { $set: { role: "admin" } });
  const ADM = await token(adminEmail);
  const report = (await call("GET", "/reports", ADM)).body.data.items.find((r) => r.targetType === "collection" && String(r.targetId) === id);
  check("the team hides it", (await call("PATCH", `/reports/${report?._id}`, ADM, { action: "hide", note: "Testing a hidden collection" })).status === 200 && (await call("GET", at())).status === 404);
  check("its owner cannot make it public again -> 403", (await call("PATCH", at(), A, { public: true })).status === 403);
  check("the team can put it back", (await call("PATCH", `/reports/${report?._id}/restore`, ADM)).status === 200 && (await call("PATCH", at(), A, { public: true })).status === 200);

  check("remove a work", (await call("DELETE", at(`/works/${works[0]._id}`), A)).status === 200 && (await db.collection("collections").findOne({ _id: new ObjectId(id) })).workIds.length === 1);
  check("rename", (await call("PATCH", at(), A, { name: "For the long hallway" })).body.data?.name === "For the long hallway");
  const demo = await token("demo.user@khayal.art", "Viewer123");
  const demoMade = await call("POST", "/collections", demo, { name: "A visitor's list", public: true });
  check("a shared demo account's collections stay private", demoMade.status === 201 && demoMade.body.data.public === false);
  await db.collection("collections").deleteOne({ _id: new ObjectId(demoMade.body.data._id) });
  const seededPublic = await db.collection("collections").findOne({ public: true, seed: true, ownerId: (await db.collection("user").findOne({ email: "demo.user@khayal.art" }))?._id });
  if (seededPublic) check("a demo account cannot reword its public collection -> 403", (await call("PATCH", `/collections/${seededPublic._id}`, demo, { name: "Written by a visitor" })).status === 403);
  // a card counts only the works its page can show
  const hiddenWork = works[1]._id;
  await db.collection("listings").updateOne({ _id: new ObjectId(hiddenWork) }, { $set: { status: "pending" } });
  const card = (await call("GET", "/collections/mine", A)).body.data.find((c) => c._id === id);
  await db.collection("listings").updateOne({ _id: new ObjectId(hiddenWork) }, { $set: { status: "approved" } });
  check("a card counts only works on view", card?.count === 0, JSON.stringify(card));
  check("delete it", (await call("DELETE", at(), A)).status === 200 && !(await db.collection("collections").findOne({ _id: new ObjectId(id) })));
} catch (error) {
  check("no crash", false, error.stack);
} finally {
  await cleanup(async (ids) => {
    await db.collection("reports").deleteMany({ reporterId: { $in: ids } });
    await db.collection("collections").deleteMany({ ownerId: { $in: ids } });
  });
  summary();
}
