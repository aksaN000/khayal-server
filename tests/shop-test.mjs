import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";
const tag = Date.now();
let studioId = null;
const email = `t.own.${tag}@example.com`, admin = `t.adm.${tag}@example.com`;
const proof = { nidOrDocument: "https://example.com/nid.jpg", authorshipProof: ["https://example.com/a.jpg", "https://example.com/b.jpg"] };
const statement = "I paint river boats in gouache and sell the originals myself, one at a time.";
try {
  await account(email); await account(admin);
  await db.collection("user").updateOne({ email: admin }, { $set: { role: "admin" } });
  const A = await token(admin); let T = await token(email);
  const id = String((await db.collection("user").findOne({ email }))._id);
  await db.collection("user").updateOne({ email }, { $set: { name: `Own Name ${tag}` } });

  check("studio shop without a name -> 400", (await call("POST", "/seller-applications", T, { type: "shop", sellAs: "studio", businessName: "", businessDescription: statement, ...proof })).status === 400);
  check("own-name selling needs I make art first", (await call("POST", "/seller-applications", T, { type: "shop", sellAs: "self", businessDescription: statement, ...proof })).status === 403);
  await call("PATCH", "/users/me", T, { makesArt: true });
  const app = await call("POST", "/seller-applications", T, { type: "shop", sellAs: "self", businessDescription: statement, ...proof });
  check("own-name shop application -> 201 with no studio name", app.status === 201 && app.body.data.businessName === null);
  check("approve -> 200", (await call("PATCH", `/seller-applications/${app.body.data._id}/review`, A, { decision: "approve" })).status === 200);
  const u = await db.collection("user").findOne({ email });
  check("seller with no studio name", u.role === "seller" && u.sellerStatus === "approved" && !u.businessName && u.artistVerified);
  T = await token(email);
  const cat = await db.collection("categories").findOne({ slug: "botanical" });
  const work = await call("POST", "/listings", T, { title: "Own name test work", description: "An original made for the own-name selling test.", images: [{ url: "https://aksan000.github.io/khayal-media/art/cma-170892.webp" }], price: 4000, categoryId: String(cat._id), condition: "new", location: "Dhaka", medium: "Gouache", widthCm: 20, heightCm: 30 });
  check("work is listed under the artist's own name", work.status === 201 && work.body.data.seller.name === `Own Name ${tag}` && work.body.data.seller.businessName === null);
  const pub = (await call("GET", `/users/${id}/public`)).body.data;
  check("profile: shop without studio", pub.hasShop === true && pub.hasStudio === false);
  check("not listed under Studios", !(await call("GET", `/users/directory?type=studios&q=${tag}`)).body.data.items.some((p) => p._id === id));
  check("listed under Artists", (await call("GET", `/users/directory?type=artists&q=${tag}`)).body.data.items.some((p) => p._id === id));
  check("cannot post as a studio without one", [400, 403].includes((await call("POST", "/posts", T, { postAs: "studio", caption: "Trying to post as a studio here." })).status));

  await call("PATCH", "/users/me", T, { businessName: "Ghat Gouache" });
  check("a person cannot give themselves a studio name", !(await db.collection("user").findOne({ email })).businessName && (await db.collection("listings").findOne({ title: "Own name test work" })).seller.name === `Own Name ${tag}`);
  const open = await call("POST", "/seller-applications", T, { type: "shop", sellAs: "studio", businessName: `Ghat Gouache ${tag}`, businessDescription: statement });
  check("an own-name seller can also open a studio", open.status === 201);
  check("own-name selling again is refused", (await call("POST", "/seller-applications", T, { type: "shop", sellAs: "self", businessDescription: statement })).status === 409);
  await call("PATCH", `/seller-applications/${open.body.data._id}/review`, A, { decision: "approve" });
  const studio = await db.collection("user").findOne({ kind: "studio", name: `Ghat Gouache ${tag}` });
  studioId = studio?._id ?? null;
  const me = await db.collection("user").findOne({ email });
  check("the studio opens, and the own shop stays", Boolean(studio) && String(studio.ownerId) === id && me.role === "seller" && me.sellerStatus === "approved");
  check("own works stay under the artist's name", (await db.collection("listings").findOne({ title: "Own name test work" })).sellerId.equals(me._id));
  check("listed under Studios now", (await call("GET", `/users/directory?type=studios&q=${tag}`)).body.data.items.some((p) => p._id === String(studio._id)));
} finally {
  if (studioId) await db.collection("user").deleteOne({ _id: studioId });
  await cleanup(async (ids) => {
    await db.collection("listings").deleteMany({ sellerId: { $in: ids } });
    await db.collection("posts").deleteMany({ authorId: { $in: ids } });
    await db.collection("sellerApplications").deleteMany({ userId: { $in: ids } });
    await db.collection("notifications").deleteMany({ userId: { $in: ids } });
  });
  summary();
}
