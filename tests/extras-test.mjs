import { ObjectId } from "mongodb";
import { API, account, call, check, cleanup, db, summary, token } from "./helpers.mjs";

const tag = Date.now();
const E = { artist: `t.exart.${tag}@example.com`, fan: `t.exfan.${tag}@example.com`, owner: `t.exown.${tag}@example.com`, maker: `t.exmak.${tag}@example.com` };
const cid = () => `c${Date.now()}${Math.random().toString(36).slice(2, 10)}`;
const as = (studio, method, path, tok, body) =>
  fetch(API + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}`, "x-act-as": String(studio) }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json() }));
let studioId;
let listingId;
let showId;
let orderId;
let customId;

try {
  for (const e of Object.values(E)) await account(e);
  const T = {};
  const id = {};
  for (const [k, e] of Object.entries(E)) {
    T[k] = await token(e);
    id[k] = (await db.collection("user").findOne({ email: e }))._id;
  }

  // commissions
  await db.collection("user").updateOne({ _id: id.artist }, { $set: { makesArt: true, messagesFrom: "following" } });
  check("an artist without a shop cannot take custom pieces", (await call("PATCH", "/users/me", T.artist, { commissions: { open: true, note: "x" } })).status === 400);
  await db.collection("user").updateOne({ _id: id.artist }, { $set: { role: "seller", sellerStatus: "approved", artistVerified: true } });
  check("an artist with a shop opens custom pieces from their profile", (await call("PATCH", "/users/me", T.artist, { commissions: { open: true, note: "Small watercolours, up to A3" } })).status === 200);
  check("the profile says so, with the note", (await call("GET", `/users/${id.artist}/public`)).body.data.commissions?.note === "Small watercolours, up to A3");
  check("a stranger's ordinary message is still refused", (await call("POST", `/messages/with/${id.artist}`, T.fan, { text: "Hello", clientId: cid() })).status === 403);
  const request = await call("POST", `/messages/with/${id.artist}`, T.fan, { text: "Commission request\nWhat I would like: our house in the rain", clientId: cid(), commission: true });
  check("but a request for a custom piece gets through", request.status === 201, JSON.stringify(request.body));

  // the finished piece is offered in the conversation, only for that person
  const conv = request.body.data.conversationId;
  const category = await db.collection("categories").findOne({ isActive: true });
  const piece = { title: `Our house in the rain ${tag}`, price: 7000, images: [{ url: "https://i.ibb.co/x/p.jpg", thumb: "https://i.ibb.co/x/p-t.jpg" }], medium: "Watercolour on cotton paper", widthCm: 30, heightCm: 40, categoryId: String(category._id), clientId: cid() };
  check("the person who asked cannot offer a piece", (await call("POST", `/messages/${conv}/offer`, T.fan, piece)).status === 403);
  const offer = await call("POST", `/messages/${conv}/offer`, T.artist, piece);
  check("the artist offers the finished piece in the chat", offer.status === 201 && offer.body.data.message.work?.title === piece.title, JSON.stringify(offer.body).slice(0, 200));
  customId = offer.body.data.listingId;
  const again = await call("POST", `/messages/${conv}/offer`, T.artist, piece);
  check("sending the same offer again does not make a second piece", again.status === 201 && again.body.data.listingId === customId && (await db.collection("listings").countDocuments({ customFor: id.fan })) === 1);
  const spare = await call("POST", `/messages/${conv}/offer`, T.artist, { ...piece, title: `Second thoughts ${tag}`, clientId: cid() });
  await call("DELETE", `/messages/${conv}/messages/${spare.body.data.message.seq}`, T.artist);
  check("unsending an offer takes the piece back", !(await db.collection("listings").findOne({ _id: new ObjectId(spare.body.data.listingId) })));
  const doc = await db.collection("listings").findOne({ _id: new ObjectId(customId) });
  check("it is reserved for that person", doc.status === "reserved" && doc.customFor.equals(id.fan));
  check("nobody else can open it", (await call("GET", `/listings/${customId}`)).status === 404 && (await call("GET", `/listings/${customId}`, T.owner)).status === 404);
  const seen = await call("GET", `/listings/${customId}`, T.fan);
  check("the person it was made for can, and is told it is theirs", seen.status === 200 && seen.body.data.madeFor?.you === true);
  check("it never appears in the collection", !(await call("GET", `/listings?search=${encodeURIComponent(piece.title)}`)).body.data.items.some((w) => w._id === customId));
  const address = { name: "Test Buyer", phone: "01712345678", address: "House 12, Road 5, Dhanmondi", city: "Dhaka" };
  check("someone else cannot buy it", (await call("POST", "/orders/checkout", T.owner, { listingId: customId, method: "stripe", shippingAddress: address })).status === 404);
  const pay = await call("POST", "/orders/checkout", T.fan, { listingId: customId, method: "stripe", shippingAddress: address });
  check("the person it was made for collects it through checkout", pay.status === 201 && pay.body.data.url?.startsWith("https://checkout.stripe.com"), JSON.stringify(pay.body).slice(0, 200));
  if (pay.body.data?.orderId) await call("POST", `/orders/${pay.body.data.orderId}/abandon`, T.fan);
  await call("PATCH", "/users/me", T.artist, { commissions: { open: false, note: "" } });
  check("closed again, the profile no longer shows it", (await call("GET", `/users/${id.artist}/public`)).body.data.commissions === null);
  await db.collection("conversations").deleteMany({ "participants.userId": id.fan });
  check("and requests follow the usual rule", (await call("POST", `/messages/with/${id.artist}`, T.fan, { text: "Commission request again", clientId: cid(), commission: true })).status === 403);

  // credits on a studio's work
  const role = new ObjectId();
  studioId = (
    await db.collection("user").insertOne({
      kind: "studio", name: `Extras Studio ${tag}`, email: `studio-ex-${tag}@studios.khayal.art`, role: "seller", sellerStatus: "approved", ownerId: id.owner,
      roles: [{ _id: role, name: "Printer", permissions: ["works", "orders"], showOnPage: true }],
      members: [{ userId: id.owner, roleId: null, joinedAt: new Date() }, { userId: id.maker, roleId: role, joinedAt: new Date() }],
      createdAt: new Date(), updatedAt: new Date(),
    })
  ).insertedId;
  const sample = await db.collection("listings").findOne({ status: "approved", seed: true });
  listingId = (
    await db.collection("listings").insertOne({ ...sample, _id: new ObjectId(), title: `Extras work ${tag}`, sellerId: studioId, seller: { ...sample.seller, id: studioId, name: `Extras Studio ${tag}` }, seed: false, credit: null })
  ).insertedId;
  check("a studio cannot credit someone outside the studio by account", (await as(studioId, "PATCH", `/listings/${listingId}`, T.owner, { credit: { userId: String(id.fan), name: "" } })).status === 400);
  const credited = await as(studioId, "PATCH", `/listings/${listingId}`, T.owner, { credit: { userId: String(id.maker), name: "anything" } });
  check("it credits one of its people, with their real name", credited.status === 200 && credited.body.data.credit?.name === E.maker.split("@")[0]);
  check("crediting does not send the work back for review", credited.body.data.status === "approved");
  check("the work shows on the maker's profile", (await call("GET", `/users/${id.maker}/public`)).body.data.credits.some((w) => w._id === String(listingId)));
  check("someone not on Khayal can be credited by name", (await as(studioId, "PATCH", `/listings/${listingId}`, T.owner, { credit: { userId: null, name: "Rahim Uddin" } })).body.data.credit?.name === "Rahim Uddin");
  await as(studioId, "PATCH", `/listings/${listingId}`, T.owner, { credit: { userId: String(id.maker), name: "" } });

  // shows they have been in
  showId = (
    await db.collection("shows").insertOne({ title: `Extras show ${tag}`, slug: `extras-show-${tag}`, subtitle: "", statement: "x".repeat(50), curator: "Khayal", curatorId: null, workIds: [listingId], published: true, status: "published", opensAt: new Date(Date.now() - 86400000), closesAt: null, createdAt: new Date(), updatedAt: new Date() })
  ).insertedId;
  check("a show with the work appears for the maker", (await call("GET", `/shows/of/${id.maker}`)).body.data.some((s) => s._id === String(showId)));
  check("and for the studio", (await call("GET", `/shows/of/${studioId}`)).body.data.some((s) => s._id === String(showId)));

  // who shipped it
  orderId = (
    await db.collection("orders").insertOne({
      buyerId: id.fan, sellerId: studioId, listingId, status: "confirmed", paymentStatus: "paid", amount: 1000, listing: { title: "Extras work", image: null },
      timeline: [{ status: "confirmed", at: new Date(), note: "Paid", by: "buyer" }], createdAt: new Date(), updatedAt: new Date(),
    })
  ).insertedId;
  const shipped = await as(studioId, "PATCH", `/orders/${orderId}/ship`, T.maker, { courier: "Pathao", trackingNote: "", parcelPhotos: ["https://i.ibb.co/abc/parcel.jpg"] });
  check("a team member ships the order", shipped.status === 200, JSON.stringify(shipped.body).slice(0, 200));
  check("the studio's timeline says who shipped it", (await db.collection("orders").findOne({ _id: orderId })).timeline.at(-1).byName === E.maker.split("@")[0]);
} catch (error) {
  check("no crash", false, error.stack);
} finally {
  if (orderId) await db.collection("orders").deleteOne({ _id: orderId });
  if (customId) {
    await db.collection("orders").deleteMany({ listingId: new ObjectId(customId) });
    await db.collection("payments").deleteMany({ listingId: new ObjectId(customId) });
    await db.collection("listings").deleteOne({ _id: new ObjectId(customId) });
  }
  if (showId) await db.collection("shows").deleteOne({ _id: showId });
  if (listingId) await db.collection("listings").deleteOne({ _id: listingId });
  if (studioId) await db.collection("user").deleteOne({ _id: studioId });
  await cleanup(async (ids) => {
    const convs = await db.collection("conversations").distinct("_id", { "participants.userId": { $in: ids } });
    await db.collection("messages").deleteMany({ conversationId: { $in: convs } });
    await db.collection("conversations").deleteMany({ _id: { $in: convs } });
    await db.collection("notifications").deleteMany({ userId: { $in: ids } });
  });
  summary();
}
