import fs from "node:fs";
import { ObjectId } from "mongodb";
import { API, account, call, check, cleanup, db, summary, token } from "./helpers.mjs";

const env = Object.fromEntries(fs.readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const tag = Date.now();
const E = { owner: `t.iown.${tag}@example.com`, helper: `t.ihelp.${tag}@example.com`, quiet: `t.iquiet.${tag}@example.com`, buyer: `t.ibuy.${tag}@example.com`, other: `t.ioth.${tag}@example.com` };
const cid = () => `c${Date.now()}${Math.random().toString(36).slice(2, 10)}`;
let studioId;

async function as(studio, method, path, tok, body) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}`, "x-act-as": String(studio) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}

try {
  for (const e of Object.values(E)) await account(e);
  const T = {}; const id = {};
  for (const [k, e] of Object.entries(E)) { T[k] = await token(e); id[k] = (await db.collection("user").findOne({ email: e }))._id; }
  const answerRole = new ObjectId(); const quietRole = new ObjectId();
  studioId = (
    await db.collection("user").insertOne({
      kind: "studio", name: `Inbox Studio ${tag}`, businessName: `Inbox Studio ${tag}`, email: `studio-${tag}@studios.khayal.art`, role: "seller", sellerStatus: "approved",
      ownerId: id.owner, roles: [{ _id: answerRole, name: "Front desk", permissions: ["messages"], showOnPage: true }, { _id: quietRole, name: "Printer", permissions: ["works"], showOnPage: true }],
      members: [{ userId: id.owner, roleId: null, joinedAt: new Date() }, { userId: id.helper, roleId: answerRole, joinedAt: new Date() }, { userId: id.quiet, roleId: quietRole, joinedAt: new Date() }],
      createdAt: new Date(), updatedAt: new Date(),
    })
  ).insertedId;

  // a collector writes to the studio
  const first = await call("POST", `/messages/with/${studioId}`, T.buyer, { text: "Hello, is the river print still available?", clientId: cid() });
  check("a collector can write to a studio", first.status === 201, JSON.stringify(first.body));
  const conv = first.body.data.conversationId;
  const notes = await db.collection("notifications").find({ type: "message_new", userId: { $in: [id.owner, id.helper, id.quiet] } }).toArray();
  check("the owner and members who answer messages are told; others are not", notes.some((n) => n.userId.equals(id.owner)) && notes.some((n) => n.userId.equals(id.helper)) && !notes.some((n) => n.userId.equals(id.quiet)));
  check("the notification opens the studio inbox", notes[0]?.link === `/dashboard/studio/${studioId}/inbox?c=${conv}`, notes[0]?.link);

  const counts = (await call("GET", "/messages/unread", T.owner)).body.data;
  check("the owner sees the studio's unread count beside their own", counts.studios?.[String(studioId)] === 1 && counts.count === 0, JSON.stringify(counts));
  check("a member who does not answer messages gets no studio count", !(String(studioId) in ((await call("GET", "/messages/unread", T.quiet)).body.data.studios ?? {})));

  // the team answers
  check("a member without the messages right cannot open the inbox", (await as(studioId, "GET", "/messages", T.quiet)).status === 403);
  const inbox = await as(studioId, "GET", "/messages", T.helper);
  check("a member who answers messages sees it in the studio inbox", inbox.status === 200 && inbox.body.data.some((c) => c._id === conv && c.unread === 1));
  check("the personal inbox stays separate", !(await call("GET", "/messages", T.helper)).body.data.some((c) => c._id === conv));
  await as(studioId, "GET", `/messages/${conv}`, T.helper);
  check("once one member reads it, it is read for the team", (await as(studioId, "GET", "/messages", T.owner)).body.data.find((c) => c._id === conv)?.unread === 0);
  check("and the collector sees it was seen", (await call("GET", `/messages/${conv}`, T.buyer)).body.data.theirReadSeq === 1);
  const reply = await as(studioId, "POST", `/messages/${conv}`, T.helper, { text: "Yes, two prints are left.", clientId: cid() });
  check("a member replies as the studio", reply.status === 201 && reply.body.data.mine === true && reply.body.data.byYou === true);
  const seen = (await call("GET", `/messages/${conv}`, T.buyer)).body.data;
  check("the collector sees who answered", seen.person._id === String(studioId) && seen.messages.at(-1).by === E.helper.split("@")[0] && seen.messages.at(-1).mine === false);
  check("teammates see who answered too", (await as(studioId, "GET", `/messages/${conv}`, T.owner)).body.data.messages.at(-1).byYou === false);

  // inside the studio
  const self = await call("POST", `/messages/with/${studioId}`, T.owner, { text: "Hi", clientId: cid() });
  check("an owner cannot message their own studio", self.status === 403 && /part of/.test(self.body.message));
  check("a member cannot either", (await call("POST", `/messages/with/${studioId}`, T.quiet, { text: "Hi", clientId: cid() })).status === 403);
  const toMember = await as(studioId, "POST", `/messages/with/${id.quiet}`, T.helper, { text: "Hi", clientId: cid() });
  check("acting as the studio, you cannot message your own teammate", toMember.status === 403 && /Talk to them from your own account/.test(toMember.body.message));
  check("teammates can still message each other personally", (await call("POST", `/messages/with/${id.quiet}`, T.helper, { text: "Coffee later?", clientId: cid() })).status === 201);

  // the studio's own settings and blocks
  check("the studio chooses who can message it", (await call("PATCH", `/studios/${studioId}`, T.owner, { messagesFrom: "nobody" })).status === 200);
  check("new people are then refused", (await call("POST", `/messages/with/${studioId}`, T.other, { text: "Hi", clientId: cid() })).status === 403);
  check("an existing conversation carries on", (await call("POST", `/messages/${conv}`, T.buyer, { text: "Lovely, thank you.", clientId: cid() })).status === 201);
  check("a member blocks someone for the studio", (await as(studioId, "POST", `/users/${id.buyer}/block`, T.helper)).status === 200);
  check("they can no longer write to the studio", (await call("POST", `/messages/${conv}`, T.buyer, { text: "Hello?", clientId: cid() })).status === 403);
  check("the block is the studio's, not the member's", !(await db.collection("user").findOne({ _id: id.helper })).blocked?.length);

  // shared demo inboxes stay closed to real people
  const rong = await db.collection("user").findOne({ email: "rong.studio@sample.khayal.art" });
  const demo = await call("POST", `/messages/with/${rong._id}`, T.other, { text: "Hi", clientId: cid() });
  check("real people cannot write to a studio whose inbox a demo account reads", demo.status === 403 && /shared demo account/.test(demo.body.message));

  // the person who acts is not told about their own action
  await call("POST", `/follows/${studioId}`, T.owner);
  await call("POST", `/follows/${studioId}`, T.other);
  const follows = await db.collection("notifications").find({ type: "follow_new", userId: id.owner }).toArray();
  check("an owner following their own studio is not told about it, but is told about others", follows.length === 1 && /started following/.test(follows[0].message), JSON.stringify(follows.map((n) => n.message)));

  // a blocked person cannot be invited into the studio
  const blockedInvite = await call("POST", `/studios/${studioId}/invites`, T.owner, { userId: String(id.buyer), roleId: String(answerRole) });
  check("the studio cannot invite someone it has blocked", blockedInvite.status === 403, JSON.stringify(blockedInvite.body));

  // someone who bought from the studio and later joined it cannot review it
  const orderId = (await db.collection("orders").insertOne({ buyerId: id.other, sellerId: studioId, status: "delivered", reviewed: false, listing: { title: "Test print", image: null }, createdAt: new Date() })).insertedId;
  await db.collection("user").updateOne({ _id: studioId }, { $push: { members: { userId: id.other, roleId: quietRole, joinedAt: new Date() } } });
  const review = await call("POST", "/reviews", T.other, { orderId: String(orderId), rating: 5, comment: "Lovely print, thank you." });
  check("a member cannot review their own studio", review.status === 409 && /part of this studio/.test(review.body.message), JSON.stringify(review.body));
  await db.collection("orders").deleteOne({ _id: orderId });

  // when a member closes their account, their replies stay with the studio
  await fetch(`${API}/users/${id.helper}/erase`, { method: "POST", headers: { "x-internal-secret": env.INTERNAL_SECRET } });
  const kept = await db.collection("messages").findOne({ conversationId: new ObjectId(conv), "sentBy.id": id.helper });
  check("their studio replies stay, signed Former member", kept?.sentBy.name === "Former member");
} catch (error) {
  check("no crash", false, error.stack);
} finally {
  if (studioId) {
    const convs = await db.collection("conversations").distinct("_id", { "participants.userId": studioId });
    await db.collection("messages").deleteMany({ conversationId: { $in: convs } });
    await db.collection("conversations").deleteMany({ _id: { $in: convs } });
    await db.collection("follows").deleteMany({ followingId: studioId });
    await db.collection("user").deleteOne({ _id: studioId });
  }
  await cleanup(async (ids) => {
    const convs = await db.collection("conversations").distinct("_id", { "participants.userId": { $in: ids } });
    await db.collection("messages").deleteMany({ conversationId: { $in: convs } });
    await db.collection("conversations").deleteMany({ _id: { $in: convs } });
    await db.collection("notifications").deleteMany({ userId: { $in: ids } });
  });
  summary();
}
