import fs from "node:fs";
import { ObjectId } from "mongodb";
import { API, call, check, db, mongo, summary, token } from "./helpers.mjs";

const env = Object.fromEntries(fs.readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const nightly = () => fetch(`${API}/maintenance/daily`, { headers: { Authorization: `Bearer ${env.CRON_SECRET}` } }).then((r) => r.json());
const as = (studio, method, path, tok, body) =>
  fetch(API + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}`, "x-act-as": String(studio) }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json() }));

try {
  // a fresh snapshot of how the sample data leaves the demo accounts
  await db.collection("demoSnapshots").deleteMany({});
  const first = await nightly();
  check("the first night saves what the demo accounts look like", first.data?.demoAccounts?.snapshot > 0, JSON.stringify(first.data?.demoAccounts));

  const tahmina = await db.collection("user").findOne({ email: "demo.artist@khayal.art" });
  const rong = await db.collection("user").findOne({ email: "rong.studio@sample.khayal.art" });
  const T = await token("demo.artist@khayal.art", "Artist123");
  const before = {
    bio: tahmina.bio ?? null,
    showCity: tahmina.showCity,
    roles: rong.roles.length,
    members: rong.members.length,
    work: await db.collection("listings").findOne({ sellerId: rong._id, status: "approved" }),
  };
  const target = await db.collection("user").findOne({ email: "alo.studio@sample.khayal.art" });
  const followedBefore = Boolean(await db.collection("follows").findOne({ followerId: tahmina._id, followingId: target._id }));
  const targetFollowers = target.followerCount ?? 0;

  // a visitor changes things
  await call("PATCH", "/users/me", T, { bio: "Changed by a visitor to the demo" });
  await call("PATCH", "/users/me/settings", T, { showCity: !(tahmina.showCity !== false) });
  check("a visitor can edit the studio's work", (await as(rong._id, "PATCH", `/listings/${before.work._id}`, T, { title: "Renamed by a visitor" })).status === 200);
  const post = await call("POST", "/posts", T, { caption: "A visitor's post from the demo account" });
  await (followedBefore ? call("DELETE", `/follows/${target._id}`, T) : call("POST", `/follows/${target._id}`, T));
  const added = (await db.collection("listings").insertOne({ ...before.work, _id: new ObjectId(), title: "Added by a visitor", seed: false })).insertedId;
  await db.collection("user").updateOne({ _id: rong._id }, { $push: { roles: { _id: new ObjectId(), name: "Visitor role", permissions: ["works"], showOnPage: true }, members: { userId: new ObjectId(), roleId: null, joinedAt: new Date() } } });
  const show = (await db.collection("shows").insertOne({ title: "Visitor show", slug: `visitor-show-${Date.now()}`, curatorId: rong._id, workIds: [], published: false, status: "draft", opensAt: new Date(), closesAt: null, createdAt: new Date(), updatedAt: new Date() })).insertedId;
  check("the changes are there before the night", (await db.collection("listings").findOne({ _id: before.work._id })).title === "Renamed by a visitor" && post.status === 201);

  // the night
  const night = await nightly();
  check("the nightly job runs", Boolean(night.data?.demoAccounts?.accounts), JSON.stringify(night.data?.demoAccounts));
  const after = await db.collection("user").findOne({ _id: tahmina._id });
  check("the demo profile is back", (after.bio ?? null) === before.bio);
  check("the demo settings are back", after.showCity === before.showCity);
  const work = await db.collection("listings").findOne({ _id: before.work._id });
  check("the studio's work is back as it was", work.title === before.work.title && work.status === before.work.status && work.price === before.work.price);
  check("works a visitor added are gone", !(await db.collection("listings").findOne({ _id: added })));
  check("posts a visitor wrote are gone", !(await db.collection("posts").findOne({ _id: new ObjectId(post.body.data._id) })));
  const studio = await db.collection("user").findOne({ _id: rong._id });
  check("the studio's roles and team are back", studio.roles.length === before.roles && studio.members.length === before.members);
  check("follows are back, with the right counts", Boolean(await db.collection("follows").findOne({ followerId: tahmina._id, followingId: target._id })) === followedBefore && ((await db.collection("user").findOne({ _id: target._id })).followerCount ?? 0) === targetFollowers);
  check("shows a visitor proposed are gone", !(await db.collection("shows").findOne({ _id: show })));

  // demo accounts may buy from each other; real people may not
  const nusratToken = await token("demo.user@khayal.art", "Viewer123");
  const nadia = await db.collection("user").findOne({ email: "demo.nadia@khayal.art" });
  const piece = await db.collection("listings").findOne({ sellerId: nadia._id, status: "reserved", seed: true });
  const address = { name: "Nusrat Jahan", phone: "01712345678", address: "House 12, Road 5, Dhanmondi", city: "Dhaka" };
  const asked = await call("GET", `/messages/with/${nadia._id}?work=${piece._id}`, nusratToken);
  check("the person a piece was made for can ask about it in chat", asked.status === 200 && asked.body.data.work?.title === piece.title, JSON.stringify(asked.body).slice(0, 160));
  check("she sees a Collect button", (await call("GET", `/listings/${piece._id}`, nusratToken)).body.data.sampleOnly === false);
  const pay = await call("POST", "/orders/checkout", nusratToken, { listingId: String(piece._id), method: "stripe", shippingAddress: address });
  check("the demo explorer can collect from a demo-run shop in test mode", pay.status === 201 && pay.body.data.url?.startsWith("https://checkout.stripe.com"), JSON.stringify(pay.body).slice(0, 200));
  const rongWork = await db.collection("listings").findOne({ sellerId: rong._id, status: "approved" });
  const outsider = await import("./helpers.mjs").then(async (h) => h.token(await h.account(`t.demoreal.${Date.now()}@example.com`)));
  check("a real account still cannot", (await call("POST", "/orders/checkout", outsider, { listingId: String(rongWork._id), method: "stripe", shippingAddress: address })).status === 403);

  // demo accounts only collect from the sample shops
  const outsiderUser = await db.collection("user").findOne({ email: { $regex: /^t\.demoreal\./ } }, { sort: { _id: -1 } });
  await db.collection("user").updateOne({ _id: outsiderUser._id }, { $set: { role: "seller", sellerStatus: "approved" } });
  const realWork = (await db.collection("listings").insertOne({ ...rongWork, _id: new ObjectId(), sellerId: outsiderUser._id, seller: { ...rongWork.seller, id: outsiderUser._id, name: "A real artist" }, seed: false, holds: [] })).insertedId;
  const refused = await call("POST", "/orders/checkout", nusratToken, { listingId: String(realWork), method: "stripe", shippingAddress: address });
  check("a demo account cannot order from a real artist", refused.status === 403 && /sample shops/.test(refused.body.message), JSON.stringify(refused.body));
  await db.collection("listings").deleteOne({ _id: realWork });

  // a real sale at a demo-staffed studio stands through the night
  const nodi = await db.collection("user").findOne({ email: "nodi.studio@sample.khayal.art" });
  const nodiWork = await db.collection("listings").findOne({ sellerId: nodi._id, status: "approved" });
  const realOrder = (await db.collection("orders").insertOne({ listingId: nodiWork._id, sellerId: nodi._id, buyerId: outsiderUser._id, status: "confirmed", paymentStatus: "paid", createdAt: new Date(), updatedAt: new Date() })).insertedId;
  await db.collection("listings").updateOne({ _id: nodiWork._id }, { $set: { status: "sold", stock: 0 } });

  // a sample order a visitor moved along goes back
  const sampleOrder = await db.collection("orders").findOne({ seed: true, buyerId: tahmina._id, status: "confirmed" });
  const cancelled = await call("PATCH", `/orders/${sampleOrder._id}/cancel`, T);
  check("a visitor cancels a sample order", cancelled.status === 200 && (await db.collection("orders").findOne({ _id: sampleOrder._id })).status !== "confirmed", JSON.stringify(cancelled.body).slice(0, 200));

  const cleared = await nightly();
  check("the nightly reset clears orders between demo accounts", cleared.data?.demoAccounts?.removedOrders >= 1 && !(await db.collection("orders").findOne({ _id: new ObjectId(pay.body.data.orderId) })), JSON.stringify(cleared.data?.demoAccounts));

  const sold = await db.collection("listings").findOne({ _id: nodiWork._id });
  check("a real person's purchase is not undone by the reset", sold.status === "sold" && sold.stock === 0, JSON.stringify({ status: sold.status, stock: sold.stock }));
  await db.collection("orders").deleteOne({ _id: realOrder });
  await db.collection("listings").updateOne({ _id: nodiWork._id }, { $set: { status: nodiWork.status, stock: nodiWork.stock } });
  const restored = await db.collection("orders").findOne({ _id: sampleOrder._id });
  check("the sample order is back as it was", restored.status === "confirmed" && restored.paymentStatus === "paid" && Math.abs(restored.paidAt - sampleOrder.paidAt) < 5 * 60 * 1000, JSON.stringify({ status: restored.status, restoredOrders: cleared.data?.demoAccounts?.restoredOrders }));

  const again = await nightly();
  check("a quiet night changes nothing more", again.data?.demoAccounts?.removedWorks === 0 && again.data?.demoAccounts?.removedPosts === 0);
  check("real accounts cannot invite a demo account into a studio", (await call("POST", `/studios/${rong._id}/invites`, T, { userId: String((await db.collection("user").findOne({ email: "demo.user@khayal.art" }))._id) })).status === 403);
} catch (error) {
  check("no crash", false, error.stack);
} finally {
  const { cleanup } = await import("./helpers.mjs");
  await cleanup();
  summary();
  await mongo.close();
}
