import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";

const tag = Date.now();
const E = { fresh: `t.dfresh.${tag}@example.com`, fan: `t.dfan.${tag}@example.com` };
const feed = (tok, extra = "") => call("GET", `/posts/feed?tab=discover&limit=12${extra}`, tok);

try {
  for (const e of Object.values(E)) await account(e);
  const T = {};
  for (const [k, e] of Object.entries(E)) T[k] = await token(e);

  const anon = await feed(null);
  check("anonymous discover works", anon.status === 200 && anon.body.data.items.length > 0 && !anon.body.data.personal);
  const fresh = await feed(T.fresh);
  check("no signals yet: popular order, no reasons", fresh.body.data.personal !== true && fresh.body.data.items.every((item) => !item.reason));
  check("no signals: same as anonymous", fresh.body.data.items.map((i) => i.post._id).join() === anon.body.data.items.map((i) => i.post._id).join());

  // the fan appreciates a less popular artist's posts
  const rokeya = await db.collection("user").findOne({ email: "rokeya.artist@sample.khayal.art" });
  const theirs = await db.collection("posts").find({ authorId: rokeya._id, isHidden: { $ne: true } }).sort({ createdAt: -1 }).toArray();
  for (const post of theirs.slice(0, 2)) await call("POST", "/appreciations/toggle", T.fan, { targetType: "post", targetId: String(post._id) });
  const anonRank = anon.body.data.items.findIndex((item) => item.post.authorId === String(rokeya._id));

  const mine = await feed(T.fan);
  check("signals: discover is personal", mine.body.data.personal === true, JSON.stringify(mine.body.message));
  const items = mine.body.data.items;
  const firstRokeya = items.findIndex((item) => item.post.authorId === String(rokeya._id));
  check("an artist you appreciate rises", firstRokeya !== -1 && (anonRank === -1 || firstRokeya < anonRank), JSON.stringify({ firstRokeya, anonRank }));
  check("their posts say why", items.filter((item) => item.post.authorId === String(rokeya._id)).some((item) => item.reason === "You appreciated their work"), JSON.stringify(items.map((i) => i.reason)));
  const counts = new Map();
  for (const item of items) counts.set(item.post.authorId, (counts.get(item.post.authorId) ?? 0) + 1);
  check("no one artist fills the page", Math.max(...counts.values()) <= 4, JSON.stringify([...counts.values()]));
  check("each post appears once", new Set(items.map((i) => i.post._id)).size === items.length);

  const next = await feed(T.fan, "&page=2");
  check("page 2 continues without repeats", next.body.data.items.every((item) => !items.some((first) => first.post._id === item.post._id)));

  const kind = await feed(T.fan, "&kind=sketch");
  check("filters still apply", kind.body.data.items.every((item) => item.post.kind === "sketch"));

  await call("PATCH", "/users/me/settings", T.fan, { personalize: false });
  const off = await feed(T.fan);
  check("personalisation off: popular order again", off.body.data.personal !== true && off.body.data.items.every((item) => !item.reason));
} catch (error) {
  check("no crash", false, error.stack);
} finally {
  await cleanup(async (ids) => {
    const likes = await db.collection("appreciations").find({ userId: { $in: ids } }).toArray();
    await db.collection("appreciations").deleteMany({ userId: { $in: ids } });
    for (const like of likes) await db.collection("posts").updateOne({ _id: like.targetId }, { $inc: { appreciationCount: -1 } });
  });
  summary();
}
