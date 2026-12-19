import { ObjectId } from "mongodb";
import { API, account, call, check, cleanup, db, summary, token } from "./helpers.mjs";
const tag = Date.now();
const created = [];
let studioId;
try {
  const admin = await account(`t.showadm.${tag}@example.com`);
  await db.collection("user").updateOne({ email: admin }, { $set: { role: "admin" } });
  const A = await token(admin);
  const U = await token(await account(`t.showuser.${tag}@example.com`));
  const works = (await call("GET", "/listings?limit=3")).body.data.items.map((w) => w._id);
  const base = { title: `Test show ${tag}`, statement: "A short statement long enough to pass the forty character rule easily.", workIds: works, opensAt: new Date(Date.now() - 86400000).toISOString() };

  const list = (await call("GET", "/shows")).body.data;
  check("public list is grouped", Array.isArray(list.onView) && Array.isArray(list.upcoming) && Array.isArray(list.past));
  check("explorer cannot create -> 403", (await call("POST", "/shows", U, base)).status === 403);
  check("one work is too few -> 400", (await call("POST", "/shows", A, { ...base, workIds: works.slice(0, 1) })).status === 400);
  check("short statement -> 400", (await call("POST", "/shows", A, { ...base, statement: "Too short" })).status === 400);
  check("closing before opening -> 400", (await call("POST", "/shows", A, { ...base, closesAt: new Date(Date.now() - 2 * 86400000).toISOString() })).status === 400);
  const draft = await call("POST", "/shows", A, base);
  created.push(draft.body.data?._id);
  check("admin creates a draft -> 201", draft.status === 201 && draft.body.data.published === false);
  const slug = draft.body.data.slug;
  check("draft hidden from the public -> 404", (await call("GET", `/shows/${slug}`)).status === 404);
  check("admin can preview the draft", (await call("GET", `/shows/${slug}`, A)).status === 200);
  const again = await call("POST", "/shows", A, base);
  created.push(again.body.data?._id);
  check("same title gets a unique address", again.body.data.slug === `${slug}-2`);
  check("publish -> 200", (await call("PATCH", `/shows/${draft.body.data._id}`, A, { published: true })).status === 200);
  const pub = await call("GET", `/shows/${slug}`);
  check("published show is public with works in order", pub.status === 200 && pub.body.data.works.map((w) => w._id).join() === works.join() && pub.body.data.state === "on-view");
  check("on-view list includes it", (await call("GET", "/shows")).body.data.onView.some((s) => s.slug === slug));
  check("upcoming when opening later", (await call("PATCH", `/shows/${draft.body.data._id}`, A, { opensAt: new Date(Date.now() + 3 * 86400000).toISOString() })).status === 200 && (await call("GET", `/shows/${slug}`)).body.data.state === "upcoming");
  check("explorer cannot delete -> 403", (await call("DELETE", `/shows/${draft.body.data._id}`, U)).status === 403);
  check("admin deletes -> 200", (await call("DELETE", `/shows/${again.body.data._id}`, A)).status === 200);

  // reminders for an upcoming show
  const showId = draft.body.data._id;
  const userId = (await db.collection("user").findOne({ email: `t.showuser.${tag}@example.com` }))._id;
  const on = await call("POST", `/shows/${showId}/remind`, U);
  check("a visitor asks to be reminded", on.status === 200 && on.body.data.reminded === true);
  check("the show says so", (await call("GET", `/shows/${slug}`, U)).body.data.reminded === true);
  await db.collection("shows").updateOne({ _id: new ObjectId(showId) }, { $set: { opensAt: new Date(Date.now() - 1000), remindersSentAt: null } });
  await call("GET", "/shows");
  const told = await db.collection("notifications").findOne({ userId, type: "show_open" });
  check("on opening day they are told, once", told?.link === `/shows/${slug}` && (await db.collection("showReminders").countDocuments({ userId })) === 0);
  await call("GET", "/shows");
  check("and not twice", (await db.collection("notifications").countDocuments({ userId, type: "show_open" })) === 1);
  check("an open show takes no reminders -> 409", (await call("POST", `/shows/${showId}/remind`, U)).status === 409);

  // in person
  const venueless = await call("POST", "/shows", A, { ...base, format: "in-person" });
  check("an in-person show needs a venue -> 400", venueless.status === 400 && /where the show is hung/.test(venueless.body.message));
  const hall = await call("POST", "/shows", A, { ...base, format: "in-person", venue: { name: "Test hall", address: "Road 1", city: "Dhaka" }, receptionAt: new Date(Date.now() + 86400000).toISOString(), receptionNote: "Tea" });
  check("in-person show with a venue and reception -> 201", hall.status === 201 && hall.body.data.venue.city === "Dhaka");

  // curators propose, the team reviews
  const artistEmail = await account(`t.showart.${tag}@example.com`);
  const R = await token(artistEmail);
  check("an unverified artist cannot curate -> 403", (await call("POST", "/shows/mine", R, base)).status === 403);
  await db.collection("user").updateOne({ email: artistEmail }, { $set: { artistVerified: true, makesArt: true } });
  // a proposal cannot reach works that are not on view, such as another artist's work waiting for review
  const hidden = await db.collection("listings").findOne({ status: "pending" }, { projection: { _id: 1 } });
  if (hidden) check("a proposal with someone else's hidden work -> 400", (await call("POST", "/shows/mine", R, { ...base, workIds: [...works.slice(0, 2), String(hidden._id)] })).status === 400);
  const proposal = await call("POST", "/shows/mine", R, { ...base, submit: true, curator: "Someone else", published: true });
  check("a verified artist proposes a show -> 201, waiting for review", proposal.status === 201 && proposal.body.data.status === "pending" && proposal.body.data.published === false);
  check("the curator is the artist, whatever they send", proposal.body.data.curator !== "Someone else");
  check("it is not public yet", (await call("GET", `/shows/${proposal.body.data.slug}`)).status === 404);
  check("the curator can preview it", (await call("GET", `/shows/${proposal.body.data.slug}`, R)).status === 200);
  check("it is in their list", (await call("GET", "/shows/mine", R)).body.data.some((s) => s._id === proposal.body.data._id));
  const otherEmail = await account(`t.showoth.${tag}@example.com`);
  await db.collection("user").updateOne({ email: otherEmail }, { $set: { artistVerified: true, makesArt: true } });
  check("another curator cannot edit it -> 404", (await call("PATCH", `/shows/mine/${proposal.body.data._id}`, await token(otherEmail), { title: "Taken over" })).status === 404);
  check("admins see it waiting", (await call("GET", "/analytics/badges", A)).body.data["/dashboard/admin/shows"] >= 1);
  await call("PATCH", `/shows/${proposal.body.data._id}`, A, { status: "rejected", reviewNote: "Please add two more works" });
  const artistId = (await db.collection("user").findOne({ email: artistEmail }))._id;
  const back = await db.collection("notifications").findOne({ userId: artistId, type: "show_returned" });
  check("sent back with a note, and the curator is told", /two more works/.test(back?.message ?? "") && back.link === "/dashboard/user/shows");
  const resend = await call("PATCH", `/shows/mine/${proposal.body.data._id}`, R, { subtitle: "Now with more works", submit: true });
  check("the curator edits and sends it again", resend.status === 200 && resend.body.data.status === "pending" && resend.body.data.reviewNote === null);
  await call("PATCH", `/shows/${proposal.body.data._id}`, A, { status: "published" });
  check("published, public, and the curator is told", (await call("GET", `/shows/${proposal.body.data.slug}`)).status === 200 && Boolean(await db.collection("notifications").findOne({ userId: artistId, type: "show_published" })));
  check("a published show is no longer the curator's to edit -> 409", (await call("PATCH", `/shows/mine/${proposal.body.data._id}`, R, { title: "Changed" })).status === 409);

  // studios curate through their roles
  const printerRole = new ObjectId();
  const printerEmail = await account(`t.showprint.${tag}@example.com`);
  const P = await token(printerEmail);
  const ownerId = (await db.collection("user").findOne({ email: otherEmail }))._id;
  const printerId = (await db.collection("user").findOne({ email: printerEmail }))._id;
  studioId = (
    await db.collection("user").insertOne({
      kind: "studio", name: `Show Studio ${tag}`, email: `studio-show-${tag}@studios.khayal.art`, role: "seller", sellerStatus: "approved", ownerId,
      roles: [{ _id: printerRole, name: "Printer", permissions: ["works"], showOnPage: true }],
      members: [{ userId: ownerId, roleId: null, joinedAt: new Date() }, { userId: printerId, roleId: printerRole, joinedAt: new Date() }],
      createdAt: new Date(), updatedAt: new Date(),
    })
  ).insertedId;
  const asStudio = (tok, method, path, body) => fetch(API + path, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}`, "x-act-as": String(studioId) }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json() }));
  check("a member whose role does not cover shows cannot curate for the studio -> 403", (await asStudio(P, "POST", "/shows/mine", { ...base, title: `Test show ${tag}` })).status === 403);
  const studioShow = await asStudio(await token(otherEmail), "POST", "/shows/mine", { ...base, submit: true });
  check("the owner proposes a show as the studio", studioShow.status === 201 && studioShow.body.data.curator === `Show Studio ${tag}` && studioShow.body.data.curatorId === String(studioId));
  check("it is listed among the studio's shows, not the person's", (await asStudio(await token(otherEmail), "GET", "/shows/mine")).body.data.some((s) => s._id === studioShow.body.data._id) && !(await call("GET", "/shows/mine", await token(otherEmail))).body.data.some((s) => s._id === studioShow.body.data._id));
} finally {
  await cleanup(async (ids) => {
    await db.collection("shows").deleteMany({ title: `Test show ${tag}` });
    await db.collection("showReminders").deleteMany({ userId: { $in: ids } });
    await db.collection("notifications").deleteMany({ userId: { $in: ids } });
    if (studioId) await db.collection("user").deleteOne({ _id: studioId });
  });
  summary();
}
