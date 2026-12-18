import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";
const tag = Date.now();
const created = [];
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
} finally {
  await cleanup(async () => {
    await db.collection("shows").deleteMany({ title: `Test show ${tag}` });
  });
  summary();
}
