import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { check, db, mongo, summary } from "./helpers.mjs";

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
  await db.collection("meta").updateOne({ _id: "sample-clock" }, { $set: { at: new Date(Date.now() - 2 * DAY) } });
  const res = await run(env.CRON_SECRET);
  check("daily run -> 200 and shifted about 48 hours", res.status === 200 && Math.abs(res.body.data.shiftedHours - 48) <= 1, JSON.stringify(res.body));
  const post2 = await db.collection("posts").findOne({ _id: post._id });
  const moved = post2.createdAt - post.createdAt;
  check("sample post moved forward 2 days", Math.abs(moved - 2 * DAY) < 60 * 1000, String(moved));
  const order2 = await db.collection("orders").findOne({ _id: order._id });
  check("order timeline moved too", Math.abs(order2.timeline[1].at - order.timeline[1].at - 2 * DAY) < 60 * 1000);
  check("real data untouched", (await db.collection("posts").findOne({ _id: real.insertedId })).createdAt.getTime() < Date.now() - 4.9 * DAY);
  await db.collection("posts").deleteOne({ _id: real.insertedId });
  const again = await run(env.CRON_SECRET);
  check("running twice in a row shifts nothing", again.body.data.shiftedHours === 0);
} finally {
  await mongo.close();
  spawnSync("npm", ["run", "seed"], { cwd: new URL("..", import.meta.url), shell: true, stdio: "ignore" });
  summary();
}
