import { ObjectId } from "mongodb";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { call, check, db, mongo, summary, token } from "./helpers.mjs";

const env = Object.fromEntries(fs.readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const run = (auth) => fetch("http://localhost:5000/maintenance/daily", { headers: auth ? { Authorization: `Bearer ${auth}` } : {} }).then(async (r) => ({ status: r.status, body: await r.json() }));
const DAY = 24 * 60 * 60 * 1000;
try {
  check("no secret -> 401", (await run(null)).status === 401);
  check("wrong secret -> 401", (await run("nope")).status === 401);
  await run(env.CRON_SECRET);
  const post = await db.collection("posts").findOne({ seed: true });
  const order = await db.collection("orders").findOne({ seed: true, "timeline.1": { $exists: true } });
  const real = await db.collection("posts").insertOne({ caption: "real post for maintenance test", createdAt: new Date(Date.now() - 5 * DAY) });
  // two hours is enough to see the shift, and keeps a test database from drifting into the future run after run
  const HOURS = 2 * 60 * 60 * 1000;
  await db.collection("meta").updateOne({ _id: "sample-clock" }, { $set: { at: new Date(Date.now() - HOURS) } });
  const res = await run(env.CRON_SECRET);
  check("daily run -> 200 and shifted about 2 hours", res.status === 200 && Math.abs(res.body.data.shiftedHours - 2) <= 1, JSON.stringify(res.body));
  const post2 = await db.collection("posts").findOne({ _id: post._id });
  const moved = post2.createdAt - post.createdAt;
  check("sample post moved forward 2 hours", Math.abs(moved - HOURS) < 60 * 1000, String(moved));
  const order2 = await db.collection("orders").findOne({ _id: order._id });
  check("order timeline moved too", Math.abs(order2.timeline[1].at - order.timeline[1].at - HOURS) < 60 * 1000);
  check("real data untouched", (await db.collection("posts").findOne({ _id: real.insertedId })).createdAt.getTime() < Date.now() - 4.9 * DAY);
  await db.collection("posts").deleteOne({ _id: real.insertedId });
  const again = await run(env.CRON_SECRET);
  check("running twice in a row shifts nothing", again.body.data.shiftedHours === 0);

  // visitors share the demo accounts, so their conversations go back to the sample each day
  const demo = await token("demo.user@khayal.art", "Viewer123");
  const demoUser = await db.collection("user").findOne({ email: "demo.user@khayal.art" });
  const nadia = await db.collection("user").findOne({ email: "demo.nadia@khayal.art" });
  const tanvir = await db.collection("user").findOne({ email: "tanvir.artist@sample.khayal.art" });
  const sample = await db.collection("conversations").findOne({ seed: true, "participants.userId": { $all: [demoUser._id, nadia._id] } });
  check("sample conversation starts with 1 unread for the demo explorer", (await call("GET", "/messages/unread", demo)).body.data.count >= 1);
  await call("GET", `/messages/${sample._id}`, demo);
  await call("POST", `/messages/${sample._id}`, demo, { text: "A visitor was here", clientId: `visit${Date.now()}` });
  const started = await call("POST", `/messages/with/${tanvir._id}`, demo, { text: "Hello from a visitor", clientId: `visit2${Date.now()}` });
  check("visitors can write to sample artists", started.status === 201);
  const daily = await run(env.CRON_SECRET);
  check("daily run resets demo conversations", daily.body.data.demoConversations >= 2, JSON.stringify(daily.body.data));
  check("visitor message removed", (await db.collection("messages").countDocuments({ conversationId: sample._id, seed: { $ne: true } })) === 0);
  check("visitor-started conversation removed", !(await db.collection("conversations").findOne({ "participants.userId": { $all: [demoUser._id, tanvir._id] } })));
  const restored = await db.collection("conversations").findOne({ _id: sample._id });
  const sampleCount = await db.collection("messages").countDocuments({ conversationId: sample._id, seed: true });
  check("sample conversation back to its last sample message", restored.lastSeq === sampleCount && /no hurry/.test(restored.lastMessage.text), `${restored.lastSeq} vs ${sampleCount}`);
  check("demo explorer has the sample unread again", (await call("GET", "/messages/unread", demo)).body.data.count >= 1);
  const linkedNotes = await db.collection("notifications").find({ link: /[?&]c=[a-f\d]{24}/ }).toArray();
  const missing = [];
  for (const note of linkedNotes) {
    const id = note.link.match(/c=([a-f\d]{24})/)[1];
    if (!(await db.collection("conversations").countDocuments({ _id: ObjectId.createFromHexString(id) }))) missing.push(id);
  }
  check("no message notes left pointing at removed chats", missing.length === 0, missing.join(","));
} finally {
  await mongo.close();
  spawnSync("npm", ["run", "seed"], { cwd: new URL("..", import.meta.url), shell: true, stdio: "ignore" });
  summary();
}
