import { account, call, check, cleanup, CLIENT, db, summary, token } from "./helpers.mjs";

const tag = Date.now();
let A;
try {
  const admin = await account(`t.siteadm.${tag}@example.com`);
  await db.collection("user").updateOne({ email: admin }, { $set: { role: "admin" } });
  A = await token(admin);
  const U = await token(await account(`t.siteuser.${tag}@example.com`));
  const realEmail = await account(`t.sitereal.${tag}@example.com`);
  const realId = (await db.collection("user").findOne({ email: realEmail }))._id;
  await call("PATCH", `/users/${realId}/ban`, A, { isBanned: true });

  const nodi = await db.collection("user").findOne({ email: "nodi.studio@sample.khayal.art" });
  const work = await db.collection("listings").findOne({ sellerId: nodi._id, status: "approved" });
  check("the site starts in demo mode", (await call("GET", "/site")).body.data.mode === "demo");
  check("only admins can switch", (await call("PATCH", "/site", U, { mode: "live" })).status === 403);

  const live = await call("PATCH", "/site", A, { mode: "live" });
  check("an admin takes the site live", live.status === 200 && live.body.data.accounts > 5, JSON.stringify(live.body));
  check("the site says it is live", (await call("GET", "/site")).body.data.mode === "live");
  check("sample studios are gone", (await call("GET", `/artists/${nodi._id}`)).status === 404);
  check("their works are gone from the collection", !(await call("GET", "/listings?limit=48")).body.data.items.some((w) => w.sellerId === String(nodi._id)));
  check("and their pages", (await call("GET", `/listings/${work._id}`)).status === 404);
  const shows = (await call("GET", "/shows")).body.data;
  check("sample shows are unpublished", ![...shows.onView, ...shows.upcoming, ...shows.past].some((s) => s.slug === "where-rivers-run"));
  check("sample reviews are hidden", !(await call("GET", "/reviews/recent")).body.data.some((r) => r.seed));
  check("admin lists show only real records", !(await call("GET", "/listings/admin/all?limit=48", A)).body.data?.items?.some((w) => w.sellerId === String(nodi._id)) && !(await call("GET", "/users?limit=50&search=sample.khayal.art", A)).body.data.items.some((u) => u.email?.endsWith("@sample.khayal.art")));
  const demoLogin = await fetch(`${CLIENT}/api/auth/sign-in/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: CLIENT }, body: JSON.stringify({ email: "demo.user@khayal.art", password: "Viewer123" }) });
  const demoBody = await demoLogin.json().catch(() => ({}));
  check("demo accounts cannot sign in", demoLogin.status >= 400 && /switched off while Khayal is live/.test(demoBody.message ?? ""), JSON.stringify(demoBody));

  const back = await call("PATCH", "/site", A, { mode: "demo" });
  check("switching back to demo", back.status === 200 && back.body.data.accounts === live.body.data.accounts);
  check("sample studios return", (await call("GET", `/artists/${nodi._id}`)).status === 200);
  check("their works return", (await call("GET", `/listings/${work._id}`)).status === 200);
  const again = (await call("GET", "/shows")).body.data;
  check("sample shows return", [...again.onView, ...again.upcoming, ...again.past].some((s) => s.slug === "where-rivers-run"));
  check("an account an admin suspended stays suspended", (await db.collection("user").findOne({ _id: realId })).isBanned === true);

  // how long featured works stay featured (the setting is put back afterwards)
  const before = (await call("GET", "/site")).body.data.featuredFor;
  check("the site says how long works stay featured", ["always", "week"].includes(before));
  check("only admins choose it", (await call("PATCH", "/site/featured", U, { featuredFor: "week" })).status === 403);
  check("an unknown choice -> 400", (await call("PATCH", "/site/featured", A, { featuredFor: "month" })).status === 400);
  const old = await db.collection("listings").findOne({ isFeatured: true, status: "approved" });
  const oldAt = old.featuredAt;
  await db.collection("listings").updateOne({ _id: old._id }, { $set: { featuredAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) } });
  const featured = async () => (await call("GET", "/listings?featured=true&limit=48")).body.data.items.map((w) => w._id);
  check("until removed: a work featured long ago is still featured", (await call("PATCH", "/site/featured", A, { featuredFor: "always" })).status === 200 && (await featured()).includes(String(old._id)));
  check("for a week: it drops off after seven days", (await call("PATCH", "/site/featured", A, { featuredFor: "week" })).status === 200 && !(await featured()).includes(String(old._id)));
  const again2 = await call("PATCH", `/listings/${old._id}/feature`, A, { isFeatured: true });
  check("featuring it again starts a new week", again2.status === 200 && (await featured()).includes(String(old._id)));
  await db.collection("listings").updateOne({ _id: old._id }, { $set: { featuredAt: oldAt } });
  await call("PATCH", "/site/featured", A, { featuredFor: before });
} catch (error) {
  check("no crash", false, error.stack);
} finally {
  if (A) await call("PATCH", "/site", A, { mode: "demo" });
  await cleanup();
  summary();
}
