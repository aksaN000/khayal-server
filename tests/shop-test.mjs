import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";
const tag = Date.now();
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

  check("add a studio name later", (await call("PATCH", "/users/me", T, { businessName: "Ghat Gouache" })).status === 200);
  check("work now shows the studio name", (await db.collection("listings").findOne({ _id: (await db.collection("listings").findOne({ title: "Own name test work" }))._id })).seller.name === "Ghat Gouache");
  check("listed under Studios now", (await call("GET", "/users/directory?type=studios&q=Ghat%20Gouache")).body.data.items.some((p) => p._id === id));
  const sp = await call("POST", "/posts", T, { postAs: "studio", caption: "A note from the new studio name." });
  check("can post as the studio", sp.body.data?.author?.type === "studio");

  check("remove the studio name", (await call("PATCH", "/users/me", T, { businessName: "" })).status === 200);
  const after = await db.collection("listings").findOne({ title: "Own name test work" });
  check("work back under own name", after.seller.name === `Own Name ${tag}` && after.seller.businessName === null);
  const moved = await db.collection("posts").findOne({ _id: (await db.collection("posts").findOne({ caption: "A note from the new studio name." }))._id });
  check("studio post moved to the artist", moved.postedAs === "self" && moved.author.type === "artist");
  check("profile shows it with personal posts", (await call("GET", `/posts/feed?author=${id}&as=self`)).body.data.items.length === 1);
} finally {
  await cleanup(async (ids) => {
    await db.collection("listings").deleteMany({ sellerId: { $in: ids } });
    await db.collection("posts").deleteMany({ authorId: { $in: ids } });
    await db.collection("sellerApplications").deleteMany({ userId: { $in: ids } });
    await db.collection("notifications").deleteMany({ userId: { $in: ids } });
  });
  summary();
}
