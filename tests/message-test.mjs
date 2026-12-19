import { ObjectId } from "mongodb";
import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";

const tag = Date.now();
const E = { a: `t.ma.${tag}@example.com`, b: `t.mb.${tag}@example.com`, c: `t.mc.${tag}@example.com`, shop: `t.mshop.${tag}@example.com` };
const cid = () => `c${Date.now()}${Math.random().toString(36).slice(2, 10)}`;
let workId;

try {
  for (const e of Object.values(E)) await account(e);
  await db.collection("user").updateOne({ email: E.b }, { $set: { makesArt: true } });
  await db.collection("user").updateOne({ email: E.shop }, { $set: { role: "seller", sellerStatus: "approved", businessName: "Message Test Shop" } });
  const T = {}; const id = {};
  for (const [k, e] of Object.entries(E)) { T[k] = await token(e); id[k] = String((await db.collection("user").findOne({ email: e }))._id); }
  workId = (await db.collection("listings").insertOne({ title: `Message test work ${tag}`, images: [{ url: "https://example.com/w.jpg" }], sellerId: new ObjectId(id.shop), status: "approved", createdAt: new Date(), test: tag })).insertedId;

  check("inbox needs sign in -> 401", (await call("GET", "/messages")).status === 401);
  check("live token needs sign in -> 401", (await call("GET", "/realtime/token")).status === 401);
  const liveRes = await call("GET", "/realtime/token", T.a);
  if (liveRes.status === 503) check("without an Ably key, live updates say they are not set up", /not set up/.test(liveRes.body.message));
  else {
    const live = liveRes.body.data;
    check("live token only listens to your own channel", live.clientId === id.a && JSON.stringify(JSON.parse(live.capability)) === JSON.stringify({ [`user:${id.a}`]: ["subscribe"] }) && typeof live.mac === "string" && !("secret" in live));
  }
  check("cannot message yourself", (await call("POST", `/messages/with/${id.a}`, T.a, { text: "hi me", clientId: cid() })).status === 403);
  check("empty message -> 400", (await call("POST", `/messages/with/${id.b}`, T.a, { text: "  ", clientId: cid() })).status === 400);
  const pre = (await call("GET", `/messages/with/${id.b}`, T.a)).body.data;
  check("before the first message there is no conversation", pre.conversationId === null && pre.canMessage === true && pre.person.name);

  // first message, and a retry with the same client id
  const first = cid();
  const s1 = await call("POST", `/messages/with/${id.b}`, T.a, { text: "Hello, I love your river sketches.", clientId: first });
  check("start a conversation -> 201", s1.status === 201 && s1.body.data.message.seq === 1 && s1.body.data.message.mine === true, JSON.stringify(s1.body));
  const conv = s1.body.data.conversationId;
  const retry = await call("POST", `/messages/with/${id.b}`, T.a, { text: "Hello, I love your river sketches.", clientId: first });
  check("a retried send is not doubled", retry.body.data.message._id === s1.body.data.message._id && retry.body.data.conversationId === conv);
  const notes = await db.collection("notifications").find({ userId: (await db.collection("user").findOne({ email: E.b }))._id, type: "message_new" }).toArray();
  check("a new conversation notifies once, even after a retry", notes.length === 1 && notes[0].link === `/messages?c=${conv}`, JSON.stringify(notes.length));
  check("with/ now points to the conversation", (await call("GET", `/messages/with/${id.b}`, T.a)).body.data.conversationId === conv);

  // unread and read
  check("b has 1 unread conversation", (await call("GET", "/messages/unread", T.b)).body.data.count === 1);
  const inboxB = (await call("GET", "/messages", T.b)).body.data;
  check("b's inbox shows a with the last message", inboxB.length === 1 && inboxB[0].person._id === id.a && inboxB[0].unread === 1 && inboxB[0].lastMessage.mine === false);
  const tb = (await call("GET", `/messages/${conv}`, T.b)).body.data;
  check("b reads the thread", tb.messages.length === 1 && tb.messages[0].mine === false && tb.canReply === true);
  check("reading clears unread", (await call("GET", "/messages/unread", T.b)).body.data.count === 0);
  check("a sees that b read it", (await call("GET", `/messages/${conv}`, T.a)).body.data.theirReadSeq === 1);

  // replies and polling
  check("b replies", (await call("POST", `/messages/${conv}`, T.b, { text: "Thank you! They are from Sylhet.", clientId: cid() })).body.data?.seq === 2);
  await call("POST", `/messages/${conv}`, T.a, { text: "Are any for sale?", clientId: cid() });
  const polled = (await call("GET", `/messages/${conv}?after=1`, T.a)).body.data.messages;
  check("polling returns only newer messages", polled.length === 2 && polled[0].seq === 2 && polled[1].seq === 3);
  check("polling with nothing new is empty", (await call("GET", `/messages/${conv}?after=3`, T.a)).body.data.messages.length === 0);
  const older = (await call("GET", `/messages/${conv}?before=2`, T.a)).body.data.messages;
  check("older page", older.length === 1 && older[0].seq === 1);
  check("outsider cannot read -> 404", (await call("GET", `/messages/${conv}`, T.c)).status === 404);
  check("outsider cannot write -> 404", (await call("POST", `/messages/${conv}`, T.c, { text: "hi", clientId: cid() })).status === 404);

  // who can message me
  check("setting: bad value -> 400", (await call("PATCH", "/users/me/settings", T.b, { messagesFrom: "friends" })).status === 400);
  await call("PATCH", "/users/me/settings", T.b, { messagesFrom: "nobody" });
  const no = await call("POST", `/messages/with/${id.b}`, T.c, { text: "Hi", clientId: cid() });
  check("nobody: a new person is refused", no.status === 403 && /not taking new messages/.test(no.body.message));
  check("nobody: with/ explains why", (await call("GET", `/messages/with/${id.b}`, T.c)).body.data.canMessage === false);
  check("nobody: an existing conversation continues", (await call("POST", `/messages/${conv}`, T.a, { text: "Still here", clientId: cid() })).status === 201);
  await call("PATCH", "/users/me/settings", T.b, { messagesFrom: "following" });
  check("following: a stranger is refused", (await call("POST", `/messages/with/${id.b}`, T.c, { text: "Hi", clientId: cid() })).status === 403);
  await call("POST", `/follows/${id.c}`, T.b);
  await call("PATCH", "/users/me/settings", T.b, { notify: { messages: false } });
  check("following: someone b follows can write", (await call("POST", `/messages/with/${id.b}`, T.c, { text: "Hi, thanks for the follow", clientId: cid() })).status === 201);

  check("muted: no notification for a new conversation", (await db.collection("notifications").countDocuments({ userId: (await db.collection("user").findOne({ email: E.b }))._id, type: "message_new" })) === 1);
  check("replies never notify", (await db.collection("notifications").countDocuments({ userId: (await db.collection("user").findOne({ email: E.a }))._id, type: "message_new" })) === 0);

  // asking about a work stays open
  await call("PATCH", "/users/me/settings", T.shop, { messagesFrom: "nobody" });
  check("shop with nobody refuses plain messages", (await call("POST", `/messages/with/${id.shop}`, T.c, { text: "Hello", clientId: cid() })).status === 403);
  const ask = await call("POST", `/messages/with/${id.shop}`, T.c, { text: "Is this framed?", clientId: cid(), workId: String(workId) });
  check("asking about their own work is allowed", ask.status === 201 && ask.body.data.message.work?.title === `Message test work ${tag}`, JSON.stringify(ask.body));
  check("a work cannot open someone else's inbox", (await call("POST", `/messages/with/${id.b}`, T.shop, { text: "Look", clientId: cid(), workId: String(workId) })).status === 403);
  check("unknown work -> 404", (await call("POST", `/messages/with/${id.a}`, T.c, { text: "x", clientId: cid(), workId: "0".repeat(24) })).status === 404);

  // blocks and hidden profiles
  await call("POST", `/users/${id.a}/block`, T.b);
  check("blocked: cannot reply", (await call("POST", `/messages/${conv}`, T.a, { text: "Hello?", clientId: cid() })).status === 403);
  check("blocked: thread says you cannot reply", (await call("GET", `/messages/${conv}`, T.a)).body.data.canReply === false);
  check("blocked: the blocker cannot write either", (await call("POST", `/messages/${conv}`, T.b, { text: "x", clientId: cid() })).status === 403);
  check("blocker's thread says they blocked", (await call("GET", `/messages/${conv}`, T.b)).body.data.blockedByYou === true && (await call("GET", `/messages/${conv}`, T.a)).body.data.blockedByYou === false);
  await call("DELETE", `/users/${id.a}/block`, T.b);
  check("unblocked: can reply again", (await call("POST", `/messages/${conv}`, T.a, { text: "Hello again", clientId: cid() })).status === 201);
  await call("PATCH", "/users/me/settings", T.c, { hidden: true });
  check("hidden: cannot start a new conversation", (await call("POST", `/messages/with/${id.a}`, T.c, { text: "Hi", clientId: cid() })).status === 403);
  check("hidden: others cannot start one with you", (await call("POST", `/messages/with/${id.c}`, T.a, { text: "Hi", clientId: cid() })).status === 404);

  // the shared demo accounts only talk to the sample artists
  const demo = await token("demo.user@khayal.art", "Viewer123");
  const demoArtist = await db.collection("user").findOne({ email: "demo.artist@khayal.art" });
  const rokeya = await db.collection("user").findOne({ email: "rokeya.artist@sample.khayal.art" });
  if (demo && demoArtist && rokeya) {
    const out = await call("POST", `/messages/with/${id.a}`, demo, { text: "Hi", clientId: cid() });
    check("demo account cannot write to real people", out.status === 403 && /sample artists/.test(out.body.message));
    const inbound = await call("POST", `/messages/with/${demoArtist._id}`, T.a, { text: "Hi", clientId: cid() });
    check("real people cannot write to a demo account", inbound.status === 403 && /shared demo account/.test(inbound.body.message));
    check("demo account can write to a sample artist", (await call("GET", `/messages/with/${rokeya._id}`, demo)).body.data?.canMessage === true);
  } else check("demo accounts exist in the dev database", false, "run npm run demo-users and npm run seed");

  // export and closing
  const exp = (await call("GET", "/users/me/export", T.a)).body.data;
  check("export includes messages you sent", exp.messagesSent?.length >= 3 && !("clientId" in exp.messagesSent[0]));
  check("inbox is newest first", (await call("GET", "/messages", T.b)).body.data[0]._id === conv);
} catch (error) {
  check("no crash", false, error.stack);
} finally {
  if (workId) await db.collection("listings").deleteOne({ _id: workId });
  await cleanup(async (ids) => {
    const convs = await db.collection("conversations").distinct("_id", { "participants.userId": { $in: ids } });
    await db.collection("messages").deleteMany({ conversationId: { $in: convs } });
    await db.collection("conversations").deleteMany({ _id: { $in: convs } });
    await db.collection("follows").deleteMany({ $or: [{ followerId: { $in: ids } }, { followingId: { $in: ids } }] });
    await db.collection("notifications").deleteMany({ userId: { $in: ids } });
  });
  summary();
}
