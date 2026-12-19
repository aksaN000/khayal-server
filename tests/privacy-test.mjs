import { ObjectId } from "mongodb";
import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";

const tag = Date.now();
const E = { a: `t.priva.${tag}@example.com`, b: `t.privb.${tag}@example.com`, owner: `t.privo.${tag}@example.com` };
const cid = () => `c${Date.now()}${Math.random().toString(36).slice(2, 10)}`;
let studioId;
let orderId;

try {
  for (const e of Object.values(E)) await account(e);
  const T = {};
  const id = {};
  for (const [k, e] of Object.entries(E)) {
    T[k] = await token(e);
    id[k] = (await db.collection("user").findOne({ email: e }))._id;
  }

  // read receipts work both ways
  const first = await call("POST", `/messages/with/${id.b}`, T.a, { text: "Hello there", clientId: cid() });
  const conv = first.body.data.conversationId;
  await call("GET", `/messages/${conv}`, T.b);
  check("with receipts on, the writer sees their message was read", (await call("GET", `/messages/${conv}`, T.a)).body.data.theirReadSeq === 1);
  check("read receipts can be turned off", (await call("PATCH", "/users/me/settings", T.b, { readReceipts: false })).status === 200);
  check("then the writer no longer sees it", (await call("GET", `/messages/${conv}`, T.a)).body.data.theirReadSeq === 0);
  await call("POST", `/messages/${conv}`, T.b, { text: "Hi", clientId: cid() });
  await call("GET", `/messages/${conv}`, T.a);
  check("and the person who turned them off does not see others' either", (await call("GET", `/messages/${conv}`, T.b)).body.data.theirReadSeq === 0);

  // how reviews are signed
  const seller = await db.collection("user").findOne({ email: "nodi.studio@sample.khayal.art" });
  const listing = await db.collection("listings").findOne({ sellerId: seller._id, status: "approved" });
  orderId = (
    await db.collection("orders").insertOne({ buyerId: id.a, sellerId: seller._id, listingId: listing._id, status: "delivered", reviewed: false, listing: { title: listing.title, image: null }, createdAt: new Date() })
  ).insertedId;
  await db.collection("user").updateOne({ _id: id.a }, { $set: { city: "Sylhet" } });
  check("a review is written", (await call("POST", "/reviews", T.a, { orderId: String(orderId), rating: 5, comment: "A careful print, well packed." })).status === 201);
  const signed = async () => (await call("GET", `/reviews/artist/${seller._id}?limit=50`)).body.data.items.find((r) => r.comment === "A careful print, well packed.");
  const named = await signed();
  check("by default it carries the reviewer's name", named?.reviewer.name === E.a.split("@")[0]);
  check("public reviews never carry the reviewer's account", named && !("reviewerId" in named) && !("orderId" in named));
  check("reviews can be signed by city instead", (await call("PATCH", "/users/me/settings", T.a, { reviewsAs: "city" })).status === 200);
  const quiet = await signed();
  check("existing reviews change too", quiet?.reviewer.name === "A collector in Sylhet" && quiet.reviewer.image === null);
  check("the reviewer still sees their own reviews", (await call("GET", "/reviews/mine", T.a)).body.data.items.some((r) => r.comment === "A careful print, well packed."));

  // studio invitations
  const role = new ObjectId();
  studioId = (
    await db.collection("user").insertOne({
      kind: "studio", name: `Privacy Studio ${tag}`, email: `studio-priv-${tag}@studios.khayal.art`, role: "seller", sellerStatus: "approved", ownerId: id.owner,
      roles: [{ _id: role, name: "Assistant", permissions: ["works"], showOnPage: true }],
      members: [{ userId: id.owner, roleId: null, joinedAt: new Date() }],
      createdAt: new Date(), updatedAt: new Date(),
    })
  ).insertedId;
  await call("PATCH", "/users/me/settings", T.b, { invitesFrom: "nobody" });
  const refused = await call("POST", `/studios/${studioId}/invites`, T.owner, { userId: String(id.b), roleId: String(role) });
  check("someone not taking invitations cannot be invited", refused.status === 403 && /not taking studio invitations/.test(refused.body.message));
  await call("PATCH", "/users/me/settings", T.b, { invitesFrom: "following" });
  check("with people I follow, a stranger's studio is refused", (await call("POST", `/studios/${studioId}/invites`, T.owner, { userId: String(id.b), roleId: String(role) })).status === 403);
  await call("POST", `/follows/${studioId}`, T.b);
  check("but following the studio lets it invite", (await call("POST", `/studios/${studioId}/invites`, T.owner, { userId: String(id.b), roleId: String(role) })).status === 201);

  // studios on profiles and studio pages
  await db.collection("user").updateOne({ _id: studioId }, { $push: { members: { userId: id.b, roleId: role, joinedAt: new Date() } } });
  check("a member shows their studio by default", (await call("GET", `/users/${id.b}/public`)).body.data.studios.length === 1);
  check("and appears on the studio page", (await call("GET", `/artists/${studioId}`)).body.data.team.some((p) => p._id === String(id.b)));
  await call("PATCH", "/users/me/settings", T.b, { showStudios: false });
  check("turned off, the profile lists no studios", (await call("GET", `/users/${id.b}/public`)).body.data.studios.length === 0);
  check("and the studio page leaves them out", !(await call("GET", `/artists/${studioId}`)).body.data.team.some((p) => p._id === String(id.b)));
  check("they still see their own studios", (await call("GET", `/users/${id.b}/public`, T.b)).body.data.studios.length === 1);
  await call("PATCH", "/users/me/settings", T.owner, { showStudios: false });
  check("an owner always stays on their own studio's page", (await call("GET", `/artists/${studioId}`)).body.data.team.some((p) => p._id === String(id.owner)));

  // search engines
  check("profiles are listed by default", (await call("GET", `/users/${id.a}/public`)).body.data.noIndex === false);
  await call("PATCH", "/users/me/settings", T.a, { noIndex: true });
  check("asking to stay out of search engines is passed to the page", (await call("GET", `/users/${id.a}/public`)).body.data.noIndex === true);

  // a hidden city stays out of search
  await call("PATCH", "/users/me", T.a, { city: `Hiddenpur${tag}` });
  await call("PATCH", "/users/me/settings", T.a, { showCity: false });
  const byCity = (await call("GET", `/users/directory?type=everyone&q=Hiddenpur${tag}`)).body.data.items;
  check("a hidden city cannot be searched", !byCity.some((p) => p._id === String(id.a)), JSON.stringify(byCity.map((p) => p.name)));

  // blocks reach appreciations too
  await db.collection("user").updateOne({ _id: id.b }, { $set: { makesArt: true } });
  const post = await call("POST", "/posts", T.b, { kind: "thought", caption: "A quiet thought about light, for the block test." });
  await call("POST", `/users/${id.a}/block`, T.b);
  check("someone blocked cannot appreciate the blocker's post -> 403", (await call("POST", "/appreciations/toggle", T.a, { targetType: "post", targetId: post.body.data?._id })).status === 403, JSON.stringify(post.body).slice(0, 160));
  await call("DELETE", `/users/${id.a}/block`, T.b);
  if (post.body.data?._id) await db.collection("posts").deleteOne({ _id: new ObjectId(post.body.data._id) });
} catch (error) {
  check("no crash", false, error.stack);
} finally {
  if (orderId) await db.collection("orders").deleteOne({ _id: orderId });
  if (studioId) {
    await db.collection("follows").deleteMany({ followingId: studioId });
    await db.collection("studioInvites").deleteMany({ studioId });
    await db.collection("user").deleteOne({ _id: studioId });
  }
  await cleanup(async (ids) => {
    await db.collection("reviews").deleteMany({ reviewerId: { $in: ids } });
    const convs = await db.collection("conversations").distinct("_id", { "participants.userId": { $in: ids } });
    await db.collection("messages").deleteMany({ conversationId: { $in: convs } });
    await db.collection("conversations").deleteMany({ _id: { $in: convs } });
    await db.collection("notifications").deleteMany({ userId: { $in: ids } });
  });
  summary();
}
