import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";
const tag = Date.now();
const E = { a: `t.sa.${tag}@example.com`, b: `t.sb.${tag}@example.com`, c: `t.sc.${tag}@example.com`, shop: `t.sshop.${tag}@example.com` };
try {
  for (const e of Object.values(E)) await account(e);
  await db.collection("user").updateOne({ email: E.a }, { $set: { makesArt: true, city: "Khulna", name: `Searchable Artist ${tag}` } });
  await db.collection("user").updateOne({ email: E.shop }, { $set: { role: "seller", sellerStatus: "approved" } });
  const studio = await db.collection("user").insertOne({ kind: "studio", name: `Settings Studio ${tag}`, businessName: `Settings Studio ${tag}`, email: `studio-${tag}@studios.khayal.art`, role: "seller", sellerStatus: "approved", members: [], roles: [], createdAt: new Date(), updatedAt: new Date(), test: tag });
  const T = {}; const id = {};
  for (const [k, e] of Object.entries(E)) { T[k] = await token(e); id[k] = String((await db.collection("user").findOne({ email: e }))._id); }

  // directory
  const dir = (await call("GET", `/users/directory?q=${tag}&type=artists`)).body.data;
  check("directory finds artists by name, not explorers", dir.items.some((x) => x._id === id.a) && !dir.items.some((x) => x._id === id.b));
  check("directory hides explorers from artists tab", !(await call("GET", `/users/directory?q=t.sb&type=artists`)).body.data.items.some((p) => p._id === id.b));
  check("studios tab lists studios", (await call("GET", `/users/directory?type=studios&q=Settings%20Studio%20${tag}`)).body.data.items[0]?._id === String(studio.insertedId));
  check("studios tab leaves out people who sell under their own name", !(await call("GET", "/users/directory?type=studios&limit=48")).body.data.items.some((p) => p._id === id.shop));
  await db.collection("user").deleteOne({ _id: studio.insertedId });
  check("directory search by city", (await call("GET", `/users/directory?q=Khulna&type=artists&limit=48`)).body.data.items.some((p) => p._id === id.a));

  // follow lists + privacy
  await call("POST", `/follows/${id.a}`, T.b);
  await call("POST", `/follows/${id.a}`, T.c);
  await call("POST", `/follows/${id.c}`, T.a);
  const fl = (await call("GET", `/follows/${id.a}/followers`, T.c)).body.data;
  check("followers list", fl.items.length === 2 && fl.items.some((p) => p._id === id.c && p.isYou));
  check("following list", (await call("GET", `/follows/${id.a}/following`)).body.data.items[0]?._id === id.c);
  check("settings: bad value -> 400", (await call("PATCH", "/users/me/settings", T.a, { commentsFrom: "friends" })).status === 400);
  check("settings: unknown key -> 400", (await call("PATCH", "/users/me/settings", T.a, { role: "admin" })).status === 400);
  check("make followers private", (await call("PATCH", "/users/me/settings", T.a, { followersPublic: false })).status === 200);
  check("private followers -> 403 for others", (await call("GET", `/follows/${id.a}/followers`, T.b)).status === 403);
  const own = (await call("GET", `/follows/${id.a}/followers`, T.a)).body.data;
  check("owner still sees own private list", own.items.length === 2 && own.private === true);
  check("profile says list is private", (await call("GET", `/users/${id.a}/public`)).body.data.followersPublic === false);

  // city
  await call("PATCH", "/users/me/settings", T.a, { showCity: false });
  check("hidden city not on profile", (await call("GET", `/users/${id.a}/public`, T.b)).body.data.city === null);
  check("owner still sees own city", (await call("GET", `/users/${id.a}/public`, T.a)).body.data.city === "Khulna");
  const p = await call("POST", "/posts", T.a, { kind: "thought", caption: "A thought with no city attached to it." });
  check("post has no city", p.body.data.author.city === null);
  const postId = p.body.data._id;

  // comments rule
  await call("PATCH", "/users/me/settings", T.a, { commentsFrom: "following" });
  check("non-followed cannot comment -> 403", (await call("POST", "/comments", T.b, { targetType: "post", targetId: postId, text: "Lovely thought" })).status === 403);
  check("followed person can comment", (await call("POST", "/comments", T.c, { targetType: "post", targetId: postId, text: "Lovely thought" })).status === 201);
  await call("PATCH", "/users/me/settings", T.a, { commentsFrom: "nobody" });
  check("comments off -> 403", (await call("POST", "/comments", T.c, { targetType: "post", targetId: postId, text: "Another one" })).status === 403);
  check("owner can still comment", (await call("POST", "/comments", T.a, { targetType: "post", targetId: postId, text: "Note to self" })).status === 201);
  await call("PATCH", "/users/me/settings", T.a, { commentsFrom: "everyone" });

  // notifications prefs
  await call("PATCH", "/users/me/settings", T.a, { notify: { follows: false } });
  await db.collection("notifications").deleteMany({ userId: (await db.collection("user").findOne({ email: E.a }))._id });
  await call("POST", `/follows/${id.a}`, T.shop);
  check("muted follow notification not sent", (await db.collection("notifications").countDocuments({ userId: (await db.collection("user").findOne({ email: E.a }))._id, type: "follow_new" })) === 0);
  check("other prefs untouched", (await db.collection("user").findOne({ email: E.a })).notify.follows === false);

  // block
  check("block -> 200", (await call("POST", `/users/${id.b}/block`, T.a)).status === 200);
  check("block removed the follow", (await db.collection("follows").countDocuments({ followerId: (await db.collection("user").findOne({ email: E.b }))._id })) === 0);
  check("blocked person cannot see profile", (await call("GET", `/users/${id.a}/public`, T.b)).status === 404);
  check("blocked person cannot follow -> 403", (await call("POST", `/follows/${id.a}`, T.b)).status === 403);
  check("blocked person cannot comment -> 403", (await call("POST", "/comments", T.b, { targetType: "post", targetId: postId, text: "Hello there" })).status === 403);
  check("blocked person cannot open the post", (await call("GET", `/posts/${postId}`, T.b)).status === 404);
  check("blocker does not see blocked in directory", (await call("GET", `/users/directory?type=everyone&q=t.sb.${tag}`, T.a)).body.data.items.length === 0);
  check("blocked does not see blocker in directory", !(await call("GET", `/users/directory?type=everyone&q=${tag}`, T.b)).body.data.items.some((x) => x._id === id.a));
  check("blocked list", (await call("GET", "/users/me/blocked", T.a)).body.data[0]?._id === id.b);
  check("profile shows blockedByYou", (await call("GET", `/users/${id.b}/public`, T.a)).body.data.blockedByYou === true);
  check("unblock", (await call("DELETE", `/users/${id.b}/block`, T.a)).status === 200 && (await call("GET", `/users/${id.a}/public`, T.b)).status === 200);
  check("cannot block yourself -> 400", (await call("POST", `/users/${id.a}/block`, T.a)).status === 400);

  // hidden
  check("shop cannot hide -> 400", (await call("PATCH", "/users/me/settings", T.shop, { hidden: true })).status === 400);
  const hide = await call("PATCH", "/users/me/settings", T.a, { hidden: true });
  check("hide -> follows removed", hide.status === 200 && /removed/.test(hide.body.message));
  const me = await db.collection("user").findOne({ email: E.a });
  check("counts are zero", me.followerCount === 0 && me.followingCount === 0);
  check("hidden profile 404 for others", (await call("GET", `/users/${id.a}/public`, T.c)).status === 404);
  check("owner sees own hidden profile", (await call("GET", `/users/${id.a}/public`, T.a)).body.data.hidden === true);
  check("hidden not in directory", !(await call("GET", `/users/directory?q=${tag}&type=artists`)).body.data.items.some((x) => x._id === id.a));
  check("cannot follow hidden -> 404", (await call("POST", `/follows/${id.a}`, T.c)).status === 404);
  check("hidden cannot follow -> 403", (await call("POST", `/follows/${id.c}`, T.a)).status === 403);
  check("hidden user's post gone for others", (await call("GET", `/posts/${postId}`, T.c)).status === 404);
  check("owner still sees own posts", (await call("GET", `/posts/feed?author=${id.a}`, T.a)).body.data.items.length === 1);
  check("unhide", (await call("PATCH", "/users/me/settings", T.a, { hidden: false })).status === 200 && (await call("GET", `/posts/${postId}`, T.c)).status === 200);

  // export
  const ex = await call("GET", "/users/me/export", T.a);
  check("export has profile and posts", ex.status === 200 && ex.body.data.profile.email === E.a && ex.body.data.posts.length === 1);
} finally {
  await cleanup(async (ids) => {
    await db.collection("posts").deleteMany({ authorId: { $in: ids } });
    await db.collection("comments").deleteMany({ authorId: { $in: ids } });
    await db.collection("follows").deleteMany({ $or: [{ followerId: { $in: ids } }, { followingId: { $in: ids } }] });
    await db.collection("notifications").deleteMany({ userId: { $in: ids } });
  });
  summary();
}
