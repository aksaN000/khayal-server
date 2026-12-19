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

  const again = await nightly();
  check("a quiet night changes nothing more", again.data?.demoAccounts?.removedWorks === 0 && again.data?.demoAccounts?.removedPosts === 0);
  check("real accounts cannot invite a demo account into a studio", (await call("POST", `/studios/${rong._id}/invites`, T, { userId: String((await db.collection("user").findOne({ email: "demo.user@khayal.art" }))._id) })).status === 403);
} catch (error) {
  check("no crash", false, error.stack);
} finally {
  summary();
  await mongo.close();
}
