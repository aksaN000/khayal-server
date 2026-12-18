import fs from "node:fs";
import { ObjectId } from "mongodb";
import { API, CLIENT, account, call, check, cleanup, db, summary, token } from "./helpers.mjs";

const env = Object.fromEntries(fs.readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const tag = Date.now();
const E = { a: `t.ca.${tag}@example.com`, b: `t.cb.${tag}@example.com`, shop: `t.cshop.${tag}@example.com` };

async function cookieFor(email, password = "Testpass1") {
  const r = await fetch(`${CLIENT}/api/auth/sign-in/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: CLIENT }, body: JSON.stringify({ email, password }) });
  return { status: r.status, cookie: r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") };
}
async function closeAccount(cookie, body) {
  const r = await fetch(`${CLIENT}/api/auth/delete-user`, { method: "POST", headers: { "Content-Type": "application/json", Origin: CLIENT, cookie }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
}

let orderId;
try {
  for (const e of Object.values(E)) await account(e);
  await db.collection("user").updateMany({ email: { $in: [E.a, E.b] } }, { $set: { makesArt: true } });
  await db.collection("user").updateOne({ email: E.shop }, { $set: { role: "seller", sellerStatus: "approved", businessName: "Close Test Shop" } });
  const T = {}; const id = {};
  for (const [k, e] of Object.entries(E)) { T[k] = await token(e); id[k] = (await db.collection("user").findOne({ email: e }))._id; }

  // the erase endpoint is only for the auth server
  check("erase without secret -> 401", (await call("POST", `/users/${id.a}/erase`)).status === 401);
  const wrong = await fetch(`${API}/users/${id.a}/erase`, { method: "POST", headers: { "x-internal-secret": "nope" } });
  check("erase with a wrong secret -> 401", wrong.status === 401);

  // a leaves a trail
  const aPost = (await call("POST", "/posts", T.a, { kind: "thought", caption: "A small thought before I go." })).body.data._id;
  const bPost = (await call("POST", "/posts", T.b, { kind: "thought", caption: "Morning light on the river." })).body.data._id;
  await call("POST", "/comments", T.b, { targetType: "post", targetId: aPost, text: "Lovely words." });
  await call("POST", "/comments", T.a, { targetType: "post", targetId: bPost, text: "The light is soft here." });
  await call("POST", "/appreciations/toggle", T.a, { targetType: "post", targetId: bPost });
  await call("POST", `/follows/${id.b}`, T.a);
  await call("POST", `/follows/${id.a}`, T.b);
  await call("POST", `/users/${id.a}/block`, T.shop);
  await call("POST", `/messages/with/${id.b}`, T.a, { text: "Goodbye for now.", clientId: `close${tag}` });
  const before = await db.collection("posts").findOne({ _id: new ObjectId(bPost) });
  check("setup: b's post has a comment and an appreciation", before.commentCount === 1 && before.appreciationCount === 1);

  // an order on its way blocks closing
  orderId = (
    await db.collection("orders").insertOne({
      buyerId: id.a, sellerId: id.shop, listingId: new ObjectId(), buyer: { name: "a", email: E.a }, seller: { name: "s", businessName: null },
      listing: { title: "Test work", image: "", kind: "original", edition: null, artist: null }, price: 1000, deliveryFee: 0, amount: 1000, fee: 0, sellerEarning: 1000,
      status: "shipped", paymentStatus: "paid", method: "card", shippingAddress: { name: "A Person", phone: "01700000000", address: "House 1, Road 2", city: "Dhaka" },
      holdUntil: null, problem: null, timeline: [], createdAt: new Date(), updatedAt: new Date(), seed: false, test: tag,
    })
  ).insertedId;
  let a = await cookieFor(E.a);
  const blocked = await closeAccount(a.cookie, { password: "Testpass1" });
  check("open order -> refused with a reason", blocked.status === 400 && /orders in progress/.test(blocked.body?.message ?? ""), JSON.stringify(blocked));
  check("refused close leaves the account", Boolean(await db.collection("user").findOne({ _id: id.a })));
  check("refused close leaves the posts", Boolean(await db.collection("posts").findOne({ _id: new ObjectId(aPost) })));

  // an open shop blocks closing
  const s = await cookieFor(E.shop);
  const shop = await closeAccount(s.cookie, { password: "Testpass1" });
  check("open shop -> refused", shop.status === 400 && /shop is still open/.test(shop.body?.message ?? ""), JSON.stringify(shop));

  // wrong password
  await db.collection("orders").updateOne({ _id: orderId }, { $set: { status: "delivered" } });
  check("wrong password -> refused", (await closeAccount(a.cookie, { password: "Wrongpass1" })).status >= 400);
  check("wrong password leaves the account", Boolean(await db.collection("user").findOne({ _id: id.a })));

  // the shared demo account is locked
  const demo = await cookieFor("demo.user@khayal.art", "Viewer123");
  check("demo account cannot be closed", (await closeAccount(demo.cookie, { password: "Viewer123" })).status === 403);
  const pw = await fetch(`${CLIENT}/api/auth/change-password`, { method: "POST", headers: { "Content-Type": "application/json", Origin: CLIENT, cookie: demo.cookie }, body: JSON.stringify({ currentPassword: "Viewer123", newPassword: "Changed123" }) });
  check("demo password cannot be changed", pw.status === 403);
  check("demo account still signs in", (await cookieFor("demo.user@khayal.art", "Viewer123")).status === 200);

  // closing for real
  const done = await closeAccount(a.cookie, { password: "Testpass1" });
  check("close account -> 200", done.status === 200 && done.body?.success === true, JSON.stringify(done));
  check("user row is gone", !(await db.collection("user").findOne({ _id: id.a })));
  check("sessions are gone", (await db.collection("session").countDocuments({ userId: id.a })) === 0);
  check("own posts are gone", (await db.collection("posts").countDocuments({ authorId: id.a })) === 0);
  check("comments on own posts are gone", (await db.collection("comments").countDocuments({ targetId: new ObjectId(aPost) })) === 0);
  check("own comments are gone", (await db.collection("comments").countDocuments({ authorId: id.a })) === 0);
  check("own appreciations are gone", (await db.collection("appreciations").countDocuments({ userId: id.a })) === 0);
  const after = await db.collection("posts").findOne({ _id: new ObjectId(bPost) });
  check("counts on others' posts are recounted", after.commentCount === 0 && after.appreciationCount === 0, JSON.stringify(after));
  check("follows both ways are gone", (await db.collection("follows").countDocuments({ $or: [{ followerId: id.a }, { followingId: id.a }] })) === 0);
  const b = await db.collection("user").findOne({ _id: id.b });
  check("follower counts are fixed", (b.followerCount ?? 0) === 0 && (b.followingCount ?? 0) === 0, JSON.stringify({ f: b.followerCount, g: b.followingCount }));
  check("conversations and messages are gone", (await db.collection("conversations").countDocuments({ "participants.userId": id.a })) === 0 && (await db.collection("messages").countDocuments({ senderId: id.a })) === 0);
  check("removed from others' block lists", !(await db.collection("user").findOne({ _id: id.shop })).blocked?.some((x) => x.equals(id.a)));
  const order = await db.collection("orders").findOne({ _id: orderId });
  check("order kept for the artist, without name or address", order && order.buyer.name === "Former member" && order.shippingAddress.address === "" && order.shippingAddress.phone === "");
  check("signing in again fails", (await cookieFor(E.a)).status >= 400);
} catch (error) {
  check("no crash", false, error.stack);
} finally {
  if (orderId) await db.collection("orders").deleteOne({ _id: orderId });
  await cleanup(async (ids) => {
    await db.collection("posts").deleteMany({ authorId: { $in: ids } });
    await db.collection("comments").deleteMany({ authorId: { $in: ids } });
    await db.collection("appreciations").deleteMany({ userId: { $in: ids } });
    await db.collection("follows").deleteMany({ $or: [{ followerId: { $in: ids } }, { followingId: { $in: ids } }] });
    await db.collection("notifications").deleteMany({ userId: { $in: ids } });
  });
  summary();
}
