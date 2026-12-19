import { MongoClient, ObjectId } from "mongodb";
import fs from "node:fs";

const CLIENT = "http://localhost:3000";
const API = "http://localhost:5000";
const env = Object.fromEntries(fs.readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const mongo = await new MongoClient(env.MONGODB_URI).connect();
const db = mongo.db(env.DB_NAME);

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + extra}`); };

async function account(email, accountType) {
  const body = { name: email.split("@")[0], email, password: "Testpass1", image: "https://example.com/a.png", accountType };
  await fetch(`${CLIENT}/api/auth/sign-up/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: CLIENT }, body: JSON.stringify(body) });
  if (accountType === "seller") await db.collection("user").updateOne({ email }, { $set: { role: "seller", sellerStatus: "pending" } });
  return email;
}
async function token(email) {
  const r = await fetch(`${CLIENT}/api/auth/sign-in/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: CLIENT }, body: JSON.stringify({ email, password: "Testpass1" }) });
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const t = await fetch(`${CLIENT}/api/auth/token`, { headers: { cookie, Origin: CLIENT } });
  return (await t.json()).token;
}
const call = async (method, path, tok, body) => {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};

const tag = Date.now();
const emails = { admin: `t.admin.${tag}@example.com`, seller: `t.seller.${tag}@example.com`, pending: `t.pending.${tag}@example.com`, buyer: `t.buyer.${tag}@example.com` };
try {
  await account(emails.admin, "user"); await account(emails.seller, "seller"); await account(emails.pending, "seller"); await account(emails.buyer, "user");
  await db.collection("user").updateOne({ email: emails.admin }, { $set: { role: "admin" } });
  await db.collection("user").updateOne({ email: emails.seller }, { $set: { sellerStatus: "approved", businessName: "Test Studio", city: "Dhaka" } });
  const T = { admin: await token(emails.admin), seller: await token(emails.seller), pending: await token(emails.pending), buyer: await token(emails.buyer) };
  check("tokens issued for all roles", Object.values(T).every(Boolean));

  const cat = { name: `Test Acrylic ${tag}`, description: "Acrylic paintings", image: "https://example.com/c.jpg" };
  check("no token create category -> 401", (await call("POST", "/categories", null, cat)).status === 401);
  check("buyer create category -> 403", (await call("POST", "/categories", T.buyer, cat)).status === 403);
  check("empty body create category -> 400", (await call("POST", "/categories", T.admin, {})).status === 400);
  const c1 = await call("POST", "/categories", T.admin, cat);
  check("admin create category -> 201", c1.status === 201, JSON.stringify(c1.body));
  const catId = c1.body.data._id; const slug = c1.body.data.slug;
  check("duplicate category -> 409", (await call("POST", "/categories", T.admin, cat)).status === 409);

  const work = { title: "Monsoon over the river", description: "Acrylic on canvas, painted on a rainy evening by the river.", images: [{ url: "https://example.com/w.jpg" }], price: 18000, categoryId: catId, condition: "new", location: "Dhaka", medium: "Acrylic on canvas", widthCm: 60, heightCm: 90 };
  check("buyer create listing -> 403", (await call("POST", "/listings", T.buyer, work)).status === 403);
  const pend = await call("POST", "/listings", T.pending, work);
  check("pending seller create listing -> 403 (waiting for approval)", pend.status === 403 && /approval/.test(pend.body.message));
  check("invalid listing body -> 400", (await call("POST", "/listings", T.seller, { ...work, price: 5 })).status === 400);
  const l1 = await call("POST", "/listings", T.seller, work);
  check("approved seller create listing -> 201 pending", l1.status === 201 && l1.body.data.status === "pending", JSON.stringify(l1.body).slice(0, 200));
  const id = l1.body.data._id;
  // browsing by colour
  const blueGreen = [{ hex: "#2F5D8A", share: 0.5 }, { hex: "#3E7A4B", share: 0.3 }, { hex: "#F4F1EA", share: 0.2 }];
  const coloured = await call("POST", "/listings", T.seller, { ...work, title: "Blue and green study", palette: blueGreen });
  check("a palette from the photo gives the work its colour families", coloured.status === 201 && coloured.body.data.colours.join() === "blue,green", JSON.stringify(coloured.body.data?.colours));
  check("a palette with a bad colour -> 400", (await call("POST", "/listings", T.seller, { ...work, palette: [{ hex: "blue", share: 1 }] })).status === 400);
  const greys = await call("PATCH", `/listings/${coloured.body.data._id}`, T.seller, { palette: [{ hex: "#222222", share: 0.6 }, { hex: "#EEEEEE", share: 0.4 }] });
  check("a black and white work is ink", greys.body.data?.colours?.join() === "ink");
  const blues = (await call("GET", "/listings?colour=blue&limit=48")).body.data.items;
  check("the collection filters by colour", blues.length > 0 && blues.every((w) => w.colours?.includes("blue")));
  check("an unknown colour -> 400", (await call("GET", "/listings?colour=plaid")).status === 400);
  const field = (await call("GET", "/listings/spectrum")).body.data;
  check("the colour field lists public works with their palettes", Array.isArray(field) && field.length > 0 && field.every((w) => w.palette.length > 0 && w.palette.length <= 4 && typeof w.title === "string"));
  check("the colour field leaves out works waiting for review", !field.some((w) => w._id === coloured.body.data._id));
  await db.collection("listings").deleteOne({ _id: new ObjectId(coloured.body.data._id) });

  check("pending listing hidden from public list", !(await call("GET", `/listings?category=${slug}`)).body.data.items.some((x) => x._id === id));
  check("pending listing 404 for public", (await call("GET", `/listings/${id}`)).status === 404);
  check("pending listing visible to owner", (await call("GET", `/listings/${id}`, T.seller)).status === 200);
  check("bad id -> 400", (await call("GET", "/listings/abc")).status === 400);
  check("missing id -> 404", (await call("GET", `/listings/${new ObjectId()}`)).status === 404);
  check("seller cannot review own work -> 403", (await call("PATCH", `/listings/${id}/review`, T.seller, { decision: "approve" })).status === 403);
  check("reject without reason -> 400", (await call("PATCH", `/listings/${id}/review`, T.admin, { decision: "reject" })).status === 400);
  check("a work waiting for review cannot be the work of the week -> 409", (await call("PATCH", `/listings/${id}/week`, T.admin)).status === 409);
  check("admin approve -> 200", (await call("PATCH", `/listings/${id}/review`, T.admin, { decision: "approve" })).body?.data?.status === "approved");

  // the work of the week, chosen by the team (the current pick is put back afterwards)
  const before = await db.collection("meta").findOne({ _id: "work-of-the-week" });
  check("only admins choose the work of the week -> 403", (await call("PATCH", `/listings/${id}/week`, T.seller)).status === 403);
  const weekly = await call("PATCH", `/listings/${id}/week`, T.admin);
  check("admin chooses the work of the week, and it is featured too", weekly.status === 200 && weekly.body.data.isFeatured === true, JSON.stringify(weekly.body).slice(0, 160));
  const shown = (await call("GET", "/listings/week")).body.data;
  check("the home page gets the chosen work", shown?.chosen === true && shown.work._id === id);
  // the team log keeps what admins did, named, and nothing that failed
  await new Promise((resolve) => setTimeout(resolve, 300));
  const log = (await call("GET", "/audit?area=work", T.admin)).body.data?.items ?? [];
  check("the team log records the work of the week, with the work's title", log.some((e) => e.action === "work.week" && e.targetId === id && typeof e.label === "string"));
  check("a refused action is not logged", !log.some((e) => e.action === "work.review" && e.targetId === "0123456789abcdef01234567"));
  check("only admins read the team log -> 403", (await call("GET", "/audit", T.seller)).status === 403);
  await db.collection("meta").updateOne({ _id: "work-of-the-week" }, { $set: { at: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) } });
  const later = (await call("GET", "/listings/week")).body.data;
  check("after seven days the most viewed featured work comes back", later?.chosen === false && later.work._id !== id);
  if (before) await db.collection("meta").replaceOne({ _id: "work-of-the-week" }, before);
  else await db.collection("meta").deleteOne({ _id: "work-of-the-week" });

  const pub = await call("GET", `/listings?category=${slug}`);
  check("approved listing in public list", pub.body.data.items.some((x) => x._id === id) && pub.body.data.meta.total === 1);
  check("search by title", (await call("GET", `/listings?search=monsoon&category=${slug}`)).body.data.meta.total === 1);
  check("search miss returns empty", (await call("GET", `/listings?search=zzzz-none&category=${slug}`)).body.data.meta.total === 0);
  check("price filter excludes", (await call("GET", `/listings?category=${slug}&maxPrice=10000`)).body.data.meta.total === 0);
  check("price filter includes", (await call("GET", `/listings?category=${slug}&minPrice=10000&maxPrice=20000`)).body.data.meta.total === 1);
  check("bad sort -> 400", (await call("GET", "/listings?sort=random")).status === 400);
  await call("GET", `/listings/${id}`);
  check("reading a work does not count a view", (await db.collection("listings").findOne({ _id: new ObjectId(id) })).views === 0);
  check("view beacon -> 200", (await call("POST", `/listings/${id}/view`)).status === 200);
  // trending counts views per day as well
  const today = await db.collection("listingViews").findOne({ listingId: new ObjectId(id), seed: { $ne: true } });
  check("a view is counted for today", today?.n >= 1);
  const trending = (await call("GET", "/listings/trending?limit=6")).body.data;
  check("trending lists public works by this week's views", Array.isArray(trending) && trending.every((w, i) => w.status === "approved" && (i === 0 || trending[i - 1].weekViews >= w.weekViews)));
  check("same visitor again is not counted twice -> 429", (await call("POST", `/listings/${id}/view`)).status === 429);
  check("one view counted", (await db.collection("listings").findOne({ _id: new ObjectId(id) })).views === 1);

  check("feature by admin", (await call("PATCH", `/listings/${id}/feature`, T.admin, { isFeatured: true })).body?.data?.isFeatured === true);
  check("featured filter", (await call("GET", `/listings?featured=true&category=${slug}`)).body.data.meta.total === 1);
  check("price-only edit stays live", (await call("PATCH", `/listings/${id}`, T.seller, { price: 17000 })).body?.data?.status === "approved");
  const e2 = await call("PATCH", `/listings/${id}`, T.seller, { title: "Monsoon over the Buriganga" });
  check("content edit goes back to review and unfeatures", e2.body?.data?.status === "pending" && e2.body.data.isFeatured === false);
  check("other seller cannot edit (buyer) -> 403", (await call("PATCH", `/listings/${id}`, T.buyer, { price: 1000 })).status === 403);
  check("my listings for seller", (await call("GET", "/listings/mine", T.seller)).body.data.meta.total === 1);
  check("admin list all with status", (await call("GET", `/listings/admin/all?status=pending&category=${slug}`, T.admin)).body.data.meta.total === 1);
  check("category with listings cannot be deleted -> 409", (await call("DELETE", `/categories/${catId}`, T.admin)).status === 409);
  const cats = await call("GET", "/categories");
  check("categories list with counts", Array.isArray(cats.body.data) && cats.body.data.some((c) => c._id === catId && c.listingCount === 1));
  check("buyer cannot delete listing -> 404", (await call("DELETE", `/listings/${id}`, T.buyer)).status === 404);
  check("seller deletes listing", (await call("DELETE", `/listings/${id}`, T.seller)).status === 200);
  check("empty category can be deleted", (await call("DELETE", `/categories/${catId}`, T.admin)).status === 200);
} finally {
  const users = await db.collection("user").find({ email: { $in: Object.values(emails) } }).toArray();
  const ids = users.map((u) => u._id);
  await db.collection("session").deleteMany({ userId: { $in: ids } });
  await db.collection("account").deleteMany({ userId: { $in: ids } });
  const gone = (await db.collection("listings").find({ sellerId: { $in: ids } }, { projection: { _id: 1 } }).toArray()).map((w) => w._id);
  await db.collection("listingViews").deleteMany({ listingId: { $in: gone } });
  await db.collection("listings").deleteMany({ sellerId: { $in: ids } });
  await db.collection("categories").deleteMany({ name: new RegExp(`^Test Acrylic ${tag}`) });
  await db.collection("auditLog").deleteMany({ adminId: { $in: ids } });
  await db.collection("user").deleteMany({ _id: { $in: ids } });
  await mongo.close();
  console.log(`\n${pass} passed, ${fail} failed (test accounts and data removed)`);
}
