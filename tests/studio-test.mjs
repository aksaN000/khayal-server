import fs from "node:fs";
import { ObjectId } from "mongodb";
import { API, account, call, check, cleanup, db, summary, token } from "./helpers.mjs";

const env = Object.fromEntries(fs.readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const tag = Date.now();
const E = { admin: `t.sadmin.${tag}@example.com`, owner: `t.sowner.${tag}@example.com`, b: `t.sb.${tag}@example.com`, c: `t.sc.${tag}@example.com`, fan: `t.sfan.${tag}@example.com` };
const studioName = `Test Studio ${tag}`;
let studioId;

async function as(studio, method, path, tok, body) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}`, "x-act-as": studio }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}

try {
  for (const e of Object.values(E)) await account(e);
  await db.collection("user").updateOne({ email: E.admin }, { $set: { role: "admin" } });
  await db.collection("user").updateMany({ email: { $in: [E.owner, E.b] } }, { $set: { artistVerified: true, makesArt: true } });
  const T = {}; const id = {};
  for (const [k, e] of Object.entries(E)) { T[k] = await token(e); id[k] = String((await db.collection("user").findOne({ email: e }))._id); }
  const cat = await db.collection("categories").findOne({ slug: "botanical" });
  const work = { title: `Studio test work ${tag}`, description: "A small study made only for the studio tests.", images: [{ url: "https://aksan000.github.io/khayal-media/art/cma-170892.webp", thumb: "https://aksan000.github.io/khayal-media/art/sm/cma-170892.webp", width: 800, height: 600 }], price: 2000, categoryId: String(cat._id), condition: "new", location: "Dhaka", medium: "Ink", widthCm: 20, heightCm: 30, deliveryFee: 100 };

  // opening a studio
  const apply = await call("POST", "/seller-applications", T.owner, { type: "shop", sellAs: "studio", businessName: studioName, businessDescription: "A test studio that prints and frames small works on paper for the tests." });
  check("apply to open a studio", apply.status === 201, JSON.stringify(apply.body));
  await call("PATCH", `/seller-applications/${apply.body.data._id}/review`, T.admin, { decision: "approve" });
  const studio = await db.collection("user").findOne({ name: studioName });
  studioId = String(studio?._id);
  check("approval creates a studio account", studio?.kind === "studio" && String(studio.ownerId) === id.owner && studio.role === "seller");
  check("the owner stays a person without a shop", (await db.collection("user").findOne({ email: E.owner })).role === "user");
  const mine = (await call("GET", "/studios/mine", T.owner)).body.data;
  check("owner sees the studio", mine.length === 1 && mine[0].owner && mine[0].permissions.includes("team"));
  check("default roles", (await call("GET", `/studios/${studioId}/team`, T.owner)).body.data.roles.map((r) => r.name).join() === "Manager,Artist");

  // acting for the studio
  check("non-member cannot act for it", (await as(studioId, "GET", "/listings/mine", T.b)).status === 403);
  check("a made-up studio id is refused", (await as(new ObjectId().toString(), "GET", "/listings/mine", T.owner)).status === 403);
  const created = await as(studioId, "POST", "/listings", T.owner, work);
  check("owner adds a work as the studio", created.status === 201 && created.body.data.sellerId === studioId && created.body.data.seller.name === studioName, JSON.stringify(created.body));
  check("the work is not the owner's own", (await call("GET", "/listings/mine", T.owner)).status === 403);
  check("studio works list", (await as(studioId, "GET", "/listings/mine", T.owner)).body.data.items.some((w) => w._id === created.body.data._id));

  // custom roles and invites
  const role = await call("POST", `/studios/${studioId}/roles`, T.owner, { name: "Printmaker", permissions: ["works"], showOnPage: true });
  check("add a custom role", role.status === 201);
  check("role names are unique", (await call("POST", `/studios/${studioId}/roles`, T.owner, { name: "printmaker" })).status === 409);
  check("invite needs the team right", (await call("POST", `/studios/${studioId}/invites`, T.b, { userId: id.c })).status === 404);
  const invite = await call("POST", `/studios/${studioId}/invites`, T.owner, { userId: id.b, roleId: role.body.data._id });
  check("invite someone with a role", invite.status === 201);
  check("no double invites", (await call("POST", `/studios/${studioId}/invites`, T.owner, { userId: id.b })).status === 409);
  const inbox = (await call("GET", "/studios/invites/mine", T.b)).body.data;
  check("invitee sees the invitation and what the role can do", inbox.length === 1 && inbox[0].roleName === "Printmaker" && inbox[0].permissions.join() === "works");
  check("invitee is notified", Boolean(await db.collection("notifications").findOne({ userId: new ObjectId(id.b), type: "studio_invite" })));
  check("someone else cannot accept it", (await call("POST", `/studios/invites/${inbox[0]._id}/accept`, T.c)).status === 404);
  check("accept", (await call("POST", `/studios/invites/${inbox[0]._id}/accept`, T.b)).status === 200);
  check("member sees the studio with the role's rights", (await call("GET", "/studios/mine", T.b)).body.data[0]?.permissions.join() === "works");

  // what each role may do
  check("works right: list works", (await as(studioId, "GET", "/listings/mine", T.b)).status === 200);
  check("works right: edit a studio work", (await as(studioId, "PATCH", `/listings/${created.body.data._id}`, T.b, { price: 2100 })).status === 200);
  check("no orders right: sales refused", (await as(studioId, "GET", "/orders/sales", T.b)).status === 403);
  check("no settings right: studio page refused", (await call("PATCH", `/studios/${studioId}`, T.b, { city: "Khulna" })).status === 403);
  check("no posts right: cannot post as the studio", (await as(studioId, "POST", "/posts", T.b, { kind: "thought", caption: "Hello from the studio." })).status === 403);
  await call("PATCH", `/studios/${studioId}/roles/${role.body.data._id}`, T.owner, { permissions: ["works", "orders", "posts"] });
  check("role change applies at once", (await as(studioId, "GET", "/orders/sales", T.b)).status === 200);
  const post = await as(studioId, "POST", "/posts", T.b, { kind: "thought", caption: "Fresh paper arrived at the studio today." });
  check("post as the studio, signed by the person", post.status === 201 && post.body.data.author.type === "studio" && post.body.data.author.name === studioName && post.body.data.postedBy?.name, JSON.stringify(post.body.data?.author));
  check("a personal post is still personal", (await call("POST", "/posts", T.b, { kind: "thought", caption: "My own little thought for today." })).body.data?.author.type === "artist");

  // people who manage the team stay within their own rights
  const recruiter = await call("POST", `/studios/${studioId}/roles`, T.owner, { name: "Recruiter", permissions: ["team", "works"] });
  const managerId = (await call("GET", `/studios/${studioId}/team`, T.owner)).body.data.roles.find((r) => r.name === "Manager")._id;
  await call("PATCH", `/studios/${studioId}/members/${id.b}`, T.owner, { roleId: recruiter.body.data._id });
  check("a team role cannot raise its own rights", (await call("PATCH", `/studios/${studioId}/roles/${recruiter.body.data._id}`, T.b, { permissions: ["team", "works", "orders", "settings"] })).status === 403);
  check("nor move itself to a bigger role", (await call("PATCH", `/studios/${studioId}/members/${id.b}`, T.b, { roleId: managerId })).status === 403);
  check("nor make a role with rights it lacks", (await call("POST", `/studios/${studioId}/roles`, T.b, { name: "Boss", permissions: ["settings"] })).status === 403);
  check("nor invite someone into one", (await call("POST", `/studios/${studioId}/invites`, T.b, { userId: id.c, roleId: managerId })).status === 403);
  check("without the orders right the sales figures are refused", (await as(studioId, "GET", "/analytics/seller", T.b)).status === 403);
  check("and the sales badge is left out", (await as(studioId, "GET", "/analytics/badges", T.b)).body.data["/dashboard/seller/sales"] === undefined);
  check("it can invite into a role within its rights", (await call("POST", `/studios/${studioId}/invites`, T.b, { userId: id.c, roleId: recruiter.body.data._id })).status === 201);
  await call("DELETE", `/studios/${studioId}/members/${id.b}`, T.owner);
  check("removing someone withdraws the invitations they sent", (await call("GET", "/studios/invites/mine", T.c)).body.data.length === 0);
  const back = await call("POST", `/studios/${studioId}/invites`, T.owner, { userId: id.b, roleId: role.body.data._id });
  await call("POST", `/studios/invites/${back.body.data._id}/accept`, T.b);
  await call("DELETE", `/studios/${studioId}/roles/${recruiter.body.data._id}`, T.owner);

  // studio page and directory
  const page = (await call("GET", `/artists/${studioId}`)).body.data;
  check("studio page lists the people shown on it", page.kind === "studio" && page.team.some((p) => p._id === id.owner && p.owner) && page.team.some((p) => p._id === id.b && p.roleName === "Printmaker"));
  await call("PATCH", `/studios/${studioId}/roles/${role.body.data._id}`, T.owner, { showOnPage: false });
  check("hidden roles stay off the page", !(await call("GET", `/artists/${studioId}`)).body.data.team.some((p) => p._id === id.b));
  check("profile shows the studio a person runs", (await call("GET", `/users/${id.owner}/public`)).body.data.studios?.[0]?.name === studioName);
  const saved = await call("PATCH", `/studios/${studioId}`, T.owner, { name: `${studioName} Press`, city: "Khulna" });
  check("rename the studio", saved.status === 200);
  check("renaming updates its works", (await db.collection("listings").findOne({ _id: new ObjectId(created.body.data._id) })).seller.name === `${studioName} Press`);
  check("studios directory includes it", (await call("GET", `/users/directory?type=studios&q=${tag}`)).body.data.items.some((p) => p._id === studioId));
  check("artists directory does not", !(await call("GET", `/users/directory?type=artists&q=${tag}`)).body.data.items.some((p) => p._id === studioId));

  // who can collect what
  await call("PATCH", `/listings/${created.body.data._id}/review`, T.admin, { decision: "approve" });
  const address = { name: "Test Buyer", phone: "01712345678", address: "House 1, Road 2", city: "Dhaka" };
  const own = await call("POST", "/orders/checkout", T.b, { listingId: created.body.data._id, method: "stripe", shippingAddress: address });
  check("a member cannot collect their own studio's work", own.status === 400 && /studio you are part of/.test(own.body.message), JSON.stringify(own.body));
  const rong = await db.collection("user").findOne({ email: "rong.studio@sample.khayal.art" });
  const rongWork = await db.collection("listings").findOne({ sellerId: rong._id, status: "approved" });
  const sample = await call("POST", "/orders/checkout", T.fan, { listingId: String(rongWork._id), method: "stripe", shippingAddress: address });
  check("a shop run by a demo account refuses real orders", sample.status === 403 && /demo accounts/.test(sample.body.message));
  check("the work page says so", (await call("GET", `/listings/${rongWork._id}`)).body.data.sampleOnly === true);
  check("other studios still take orders", (await call("GET", `/listings/${created.body.data._id}`)).body.data.sampleOnly === false);

  // notifications reach the right people
  await call("POST", `/follows/${studioId}`, T.fan);
  const follows = await db.collection("notifications").find({ type: "follow_new", userId: { $in: [new ObjectId(id.owner), new ObjectId(id.b), new ObjectId(studioId)] } }).toArray();
  check("a new follower reaches people with the posts right, not the studio account", follows.some((n) => String(n.userId) === id.owner) && follows.some((n) => String(n.userId) === id.b) && !follows.some((n) => String(n.userId) === studioId));
  check("each member's note names the studio it is about", follows.filter((n) => String(n.userId) === id.owner).every((n) => String(n.studio?.id) === studioId && Boolean(n.studio?.name)));
  // a member who follows the studio as themselves is not told about their own follow
  await call("POST", `/follows/${studioId}`, T.b);
  const selfNotes = await db.collection("notifications").countDocuments({ type: "follow_new", userId: new ObjectId(id.b), message: { $regex: "^" + (await db.collection("user").findOne({ _id: new ObjectId(id.b) })).name } });
  check("no note about your own follow", selfNotes === 0, String(selfNotes));

  // shared demo accounts cannot change any studio's team
  const demoOwner = await token("demo.artist@khayal.art", "Artist123");
  const demoStudio = (await call("GET", "/studios/mine", demoOwner)).body.data?.find((x) => x.owner);
  const rongTeam = demoStudio ? (await call("GET", `/studios/${demoStudio._id}/team`, demoOwner)).body.data : null;
  const someone = rongTeam?.members.find((m) => !m.owner);
  if (someone) check("a demo owner cannot remove a member -> 403", (await call("DELETE", `/studios/${demoStudio._id}/members/${someone.person._id}`, demoOwner)).status === 403);
  if (rongTeam?.roles[0]) check("nor rename a role -> 403", (await call("PATCH", `/studios/${demoStudio._id}/roles/${rongTeam.roles[0]._id}`, demoOwner, { name: "Visitor" })).status === 403);
  // the invite search tells studios from people who sell under a shop name
  check("studios are marked in person cards", (await call("GET", `/users/directory?type=everyone&q=${encodeURIComponent(studioName)}`, T.owner)).body.data.items.some((p) => p.isStudio === true));

  // leaving, removing, handing over
  check("the owner cannot leave", (await call("POST", `/studios/${studioId}/leave`, T.owner)).status === 400);
  const erase = await fetch(`${API}/users/${id.owner}/erase`, { method: "POST", headers: { "x-internal-secret": env.INTERNAL_SECRET } }).then(async (r) => ({ status: r.status, body: await r.json() }));
  check("the owner cannot close their account while owning a studio", erase.status === 409 && /Hand the studio over/.test(erase.body.message), JSON.stringify(erase.body));
  const inviteC = await call("POST", `/studios/${studioId}/invites`, T.owner, { userId: id.c });
  check("decline an invitation", (await call("POST", `/studios/invites/${inviteC.body.data._id}/decline`, T.c)).status === 200 && (await call("GET", "/studios/invites/mine", T.c)).body.data.length === 0);
  // never to someone who cannot sign in
  await db.collection("user").updateOne({ _id: new ObjectId(id.b) }, { $set: { isBanned: true } });
  check("not to a suspended member -> 409", (await call("POST", `/studios/${studioId}/transfer`, T.owner, { userId: id.b })).status === 409);
  check("the team list marks them suspended", (await call("GET", `/studios/${studioId}/team`, T.owner)).body.data.members.find((m) => m.person._id === id.b)?.suspended === true);
  await db.collection("user").updateOne({ _id: new ObjectId(id.b) }, { $set: { isBanned: false } });
  // the team can see a studio's people and hand it on, for when its owner cannot
  const teamAdminEmail = `t.studioadmin.${tag}@example.com`;
  await account(teamAdminEmail);
  await db.collection("user").updateOne({ email: teamAdminEmail }, { $set: { role: "admin" } });
  const TA = await token(teamAdminEmail);
  check("only the team reads a studio's people this way -> 403", (await call("GET", `/studios/${studioId}/people`, T.b)).status === 403);
  const peopleNow = (await call("GET", `/studios/${studioId}/people`, TA)).body.data ?? [];
  check("the team sees the studio's people and its owner", peopleNow.some((m) => m.owner && m.person._id === id.owner));
  check("hand over to a member", (await call("POST", `/studios/${studioId}/transfer`, T.owner, { userId: id.b })).status === 200);
  const after = await db.collection("user").findOne({ _id: new ObjectId(studioId) });
  check("new owner, old owner keeps a role with every right", String(after.ownerId) === id.b && after.roles.find((r) => String(r._id) === String(after.members.find((m) => String(m.userId) === id.owner).roleId))?.permissions.length === 7);
  check("the old owner can now leave", (await call("POST", `/studios/${studioId}/leave`, T.owner)).status === 200);
  check("after leaving, no access", (await as(studioId, "GET", "/listings/mine", T.owner)).status === 403);
  check("the studio account cannot sign in", !(await db.collection("account").findOne({ userId: new ObjectId(studioId) })));
} catch (error) {
  check("no crash", false, error.stack);
} finally {
  if (studioId) {
    const sid = new ObjectId(studioId);
    await db.collection("listings").deleteMany({ sellerId: sid });
    await db.collection("posts").deleteMany({ authorId: sid });
    await db.collection("follows").deleteMany({ followingId: sid });
    await db.collection("studioInvites").deleteMany({ studioId: sid });
    await db.collection("user").deleteOne({ _id: sid });
  }
  await cleanup(async (ids) => {
    await db.collection("posts").deleteMany({ authorId: { $in: ids } });
    await db.collection("follows").deleteMany({ $or: [{ followerId: { $in: ids } }, { followingId: { $in: ids } }] });
    await db.collection("notifications").deleteMany({ userId: { $in: ids } });
    await db.collection("sellerApplications").deleteMany({ userId: { $in: ids } });
    await db.collection("studioInvites").deleteMany({ $or: [{ userId: { $in: ids } }, { invitedBy: { $in: ids } }] });
  });
  summary();
}
