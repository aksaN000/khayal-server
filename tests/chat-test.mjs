import { ObjectId } from "mongodb";
import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";

const tag = Date.now();
const E = { a: `t.chata.${tag}@example.com`, b: `t.chatb.${tag}@example.com` };
const cid = () => `c${Date.now()}${Math.random().toString(36).slice(2, 10)}`;
const PHOTO = { url: "https://i.ibb.co/abc/photo.jpg", thumb: "https://i.ibb.co/abc/photo-thumb.jpg" };

try {
  for (const e of Object.values(E)) await account(e);
  const A = await token(E.a);
  const B = await token(E.b);
  const bId = (await db.collection("user").findOne({ email: E.b }))._id;

  const first = await call("POST", `/messages/with/${bId}`, A, { text: "Is the river print still available?", clientId: cid() });
  const conv = first.body.data.conversationId;
  const at = (seq) => `/messages/${conv}/messages/${seq}`;

  // replies quote the message they answer
  const reply = await call("POST", `/messages/${conv}`, B, { text: "Yes, two are left.", clientId: cid(), replyTo: 1 });
  check("a reply quotes the message it answers", reply.status === 201 && reply.body.data.replyTo?.seq === 1 && /river print/.test(reply.body.data.replyTo.text) && reply.body.data.replyTo.mine === false);

  // photos
  check("photos from elsewhere on the web are refused", (await call("POST", `/messages/${conv}`, A, { images: [{ url: "https://evil.example/x.jpg", thumb: "https://evil.example/x.jpg" }], clientId: cid() })).status === 400);
  check("more than 4 photos are refused", (await call("POST", `/messages/${conv}`, A, { images: Array(5).fill(PHOTO), clientId: cid() })).status === 400);
  const photo = await call("POST", `/messages/${conv}`, A, { images: [PHOTO], clientId: cid() });
  check("a photo can be sent on its own", photo.status === 201 && photo.body.data.images.length === 1);
  check("the inbox says a photo was sent", (await call("GET", "/messages", B)).body.data.find((c) => c._id === conv)?.lastMessage.text === "Sent a photo");

  // reactions reach the other side as changes
  const since = (await call("GET", `/messages/${conv}`, A)).body.data.now;
  check("a reaction must be one of the set", (await call("PUT", `${at(1)}/reaction`, B, { emoji: "🔥" })).status === 400);
  check("someone reacts to a message", (await call("PUT", `${at(1)}/reaction`, B, { emoji: "❤️" })).status === 200);
  const seen = (await call("GET", `/messages/${conv}?after=3&since=${encodeURIComponent(since)}`, A)).body.data;
  const changed = seen.changed.find((m) => m.seq === 1);
  check("the other side gets the change without reloading", changed?.reactions[0]?.emoji === "❤️" && changed.reactions[0].count === 1 && changed.reactions[0].mine === false);
  await call("PUT", `${at(1)}/reaction`, B, { emoji: "👍" });
  check("one reaction per person, the new one replaces the old", (await call("GET", `/messages/${conv}`, B)).body.data.messages[0].reactions.map((r) => r.emoji).join() === "👍");
  await call("PUT", `${at(1)}/reaction`, B, { emoji: null });
  check("and it can be taken back", (await call("GET", `/messages/${conv}`, B)).body.data.messages[0].reactions.length === 0);

  // edit and unsend
  check("the writer may edit for a while", (await call("GET", `/messages/${conv}`, A)).body.data.messages[0].canEdit === true);
  check("nobody else can edit it", (await call("PATCH", at(1), B, { text: "Changed by someone else" })).status === 403);
  const edited = await call("PATCH", at(1), A, { text: "Is the river print still available, framed?" });
  check("an edit shows as edited", edited.status === 200 && edited.body.data.edited === true && /framed/.test(edited.body.data.text));
  await db.collection("messages").updateOne({ conversationId: new ObjectId(conv), seq: 2 }, { $set: { createdAt: new Date(Date.now() - 20 * 60 * 1000) } });
  check("after the edit window it can no longer be edited", (await call("PATCH", at(2), B, { text: "Too late" })).status === 409);
  const unsent = await call("DELETE", at(3), A);
  check("unsending clears the message for everyone", unsent.status === 200 && unsent.body.data.unsent === true && unsent.body.data.images.length === 0);
  check("the inbox says it was unsent", (await call("GET", "/messages", B)).body.data.find((c) => c._id === conv)?.lastMessage.text === "Message unsent");
  check("an unsent message takes no reactions", (await call("PUT", `${at(3)}/reaction`, B, { emoji: "❤️" })).status === 409);

  // typing
  check("typing is passed on", (await call("POST", `/messages/${conv}/typing`, A)).status === 200);

  // pin, mute, archive
  await call("PATCH", `/messages/${conv}/state`, B, { pinned: true, muted: true });
  const row = (await call("GET", "/messages", B)).body.data.find((c) => c._id === conv);
  check("a conversation can be pinned and muted", row?.pinned === true && row.muted === true);
  await call("POST", `/messages/${conv}`, A, { text: "One more question", clientId: cid() });
  check("a muted conversation still shows unread", (await call("GET", "/messages", B)).body.data.find((c) => c._id === conv)?.unread > 0);
  check("but does not add to the header badge", (await call("GET", "/messages/unread", B)).body.data.count === 0);
  await call("PATCH", `/messages/${conv}/state`, B, { archived: true, muted: false });
  check("a conversation can be archived", (await call("GET", "/messages", B)).body.data.find((c) => c._id === conv)?.archived === true);
  await call("POST", `/messages/${conv}`, A, { text: "Are you there?", clientId: cid() });
  check("a new message brings it back from the archive", (await call("GET", "/messages", B)).body.data.find((c) => c._id === conv)?.archived === false);
} catch (error) {
  check("no crash", false, error.stack);
} finally {
  await cleanup(async (ids) => {
    const convs = await db.collection("conversations").distinct("_id", { "participants.userId": { $in: ids } });
    await db.collection("messages").deleteMany({ conversationId: { $in: convs } });
    await db.collection("conversations").deleteMany({ _id: { $in: convs } });
    await db.collection("notifications").deleteMany({ userId: { $in: ids } });
  });
  summary();
}
