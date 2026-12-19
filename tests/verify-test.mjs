import { API, account, call, check, cleanup, db, summary, token } from "./helpers.mjs";
const tag = Date.now();
let studioId = null;
const statement = "I draw the river boats near my home in ink on weekends, only for the joy of it.";
const proof = { nidOrDocument: "https://example.com/nid.jpg", authorshipProof: ["https://example.com/a.jpg", "https://example.com/b.jpg"] };
const email = `t.hobby.${tag}@example.com`;
try {
  const admin = await account(`t.adm.${tag}@example.com`);
  await db.collection("user").updateOne({ email: admin }, { $set: { role: "admin" } });
  const A = await token(admin);
  const H = await token(await account(email));
  const id = String((await db.collection("user").findOne({ email }))._id);

  check("an explorer cannot ask to be verified", (await call("POST", "/seller-applications", H, { type: "verify", businessDescription: statement, ...proof })).status === 403);
  check("an explorer can still open a studio", (await call("POST", "/seller-applications", H, { type: "shop", sellAs: "studio", businessName: "", businessDescription: statement, ...proof })).status === 400);
  await call("PATCH", "/users/me", H, { makesArt: true });
  check("verify without proof -> 400", (await call("POST", "/seller-applications", H, { type: "verify", businessDescription: statement })).status === 400);
  check("verify with short statement -> 400", (await call("POST", "/seller-applications", H, { type: "verify", businessDescription: "short", ...proof })).status === 400);
  check("shop without studio name -> 400", (await call("POST", "/seller-applications", H, { type: "shop", businessDescription: statement, ...proof })).status === 400);
  const sent = await call("POST", "/seller-applications", H, { type: "verify", businessDescription: statement, ...proof });
  check("verify request -> 201", sent.status === 201 && sent.body.data.type === "verify" && sent.body.data.businessName === null);
  check("the artist flag stays on while waiting", (await db.collection("user").findOne({ email })).makesArt === true);
  check("can post as artist while waiting", (await call("POST", "/posts", H, { kind: "thought", caption: "Waiting to be verified, still drawing." })).body?.data?.author?.isArtist === false);
  check("second request while waiting -> 409", (await call("POST", "/seller-applications", H, { type: "verify", businessDescription: statement, ...proof })).status === 409);
  const filtered = (await call("GET", "/seller-applications?status=pending&type=verify&limit=50", A)).body.data.items;
  check("admin filters by type", filtered.length > 0 && filtered.every((x) => x.type === "verify"));
  const shops = (await call("GET", "/seller-applications?status=pending&type=shop&limit=50", A)).body.data.items;
  check("shop filter excludes verification", !shops.some((x) => x.applicant.email === email));
  const pending = filtered.find((x) => x.applicant.email === email);
  check("approve verification -> 200", (await call("PATCH", `/seller-applications/${pending._id}/review`, A, { decision: "approve" })).status === 200);
  const verified = await db.collection("user").findOne({ email });
  check("verified hobbyist keeps explorer role", verified.artistVerified === true && verified.role === "user" && !verified.sellerStatus);
  check("old post now shows the tick", (await db.collection("posts").findOne({ authorId: verified._id })).author.isArtist === true);
  const H2 = await token(email);
  const post = await call("POST", "/posts", H2, { kind: "sketch", caption: "A quick ink study of the ferry ghat." });
  check("new post: verified artist, not studio", post.body?.data?.author?.isArtist === true && post.body.data.author.type === "artist");
  check("cannot post as studio without a shop -> 403", [400, 403].includes((await call("POST", "/posts", H2, { postAs: "studio", kind: "thought", caption: "Pretending to be a studio here." })).status));
  check("cannot list works without a shop -> 403", (await call("POST", "/listings", H2, { title: "x" })).status === 403);
  const pub = (await call("GET", `/users/${id}/public`)).body.data;
  check("public profile: verified artist, no shop", pub.isArtist === true && pub.makesArt === true && pub.hasShop === false && pub.businessName === null);
  check("verify again -> 409", (await call("POST", "/seller-applications", H2, { type: "verify", businessDescription: statement, ...proof })).status === 409);
  check("artist can set cover and portfolio", (await call("PATCH", "/users/me", H2, { profileCover: "https://example.com/c.jpg", coverImage: "https://example.com/s.jpg", portfolioUrl: "https://example.com/p" })).body?.data?.profileCover === "https://example.com/c.jpg");
  check("but not a studio cover", !(await db.collection("user").findOne({ email })).coverImage);
  check("but not a studio name", !(await call("PATCH", "/users/me", H2, { businessName: "Sneaky" })).body?.data?.businessName);
  const suggestions = (await call("GET", "/follows/suggestions")).body.data;
  check("suggestions can include verified hobbyists", Array.isArray(suggestions) && suggestions.every((s) => typeof s.verified === "boolean" && typeof s.reason === "string"));

  const shop = await call("POST", "/seller-applications", H2, { type: "shop", businessName: "Ghat Ink", businessDescription: statement });
  check("verified artist opens a shop without ID -> 201", shop.status === 201 && shop.body.data.nidOrDocument === null);
  const sp = (await call("GET", "/seller-applications?status=pending&type=shop&limit=50", A)).body.data.items.find((x) => x.applicant.email === email);
  check("approve shop -> 200", (await call("PATCH", `/seller-applications/${sp._id}/review`, A, { decision: "approve" })).status === 200);
  const owner = await db.collection("user").findOne({ email });
  const ghat = await db.collection("user").findOne({ kind: "studio", ownerId: owner._id });
  studioId = ghat?._id;
  check("approval opens a studio the artist owns", ghat?.name === "Ghat Ink" && owner.role === "user" && owner.artistVerified && !owner.businessName);
  const H3 = await token(email);
  const studioPost = await fetch(`${API}/posts`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${H3}`, "x-act-as": String(ghat._id) }, body: JSON.stringify({ postAs: "studio", kind: "thought", caption: "First note from the new studio." }) }).then((r) => r.json());
  check("can now post as the studio", studioPost.data?.author?.type === "studio" && studioPost.data.author.name === "Ghat Ink");
  const self = (await call("GET", `/posts/feed?author=${id}&as=self&limit=20`)).body.data.items;
  const studio = (await call("GET", `/posts/feed?author=${ghat._id}&as=studio&limit=20`)).body.data.items;
  check("profile shows only personal posts", self.length === 2 && self.every((i) => i.post.postedAs !== "studio"));
  check("studio page shows only studio posts", studio.length === 1 && studio[0].post.postedAs === "studio");
  check("notifications for both decisions", (await db.collection("notifications").countDocuments({ userId: owner._id, type: "application_approved" })) === 2);

  // the team verifies, removes a tick, opens and closes a shop
  const pEmail = `t.teamtools.${tag}@example.com`;
  await account(pEmail);
  const pid = String((await db.collection("user").findOne({ email: pEmail }))._id);
  check("the team verifies someone directly", (await call("PATCH", `/users/${pid}/artist`, A, { verified: true })).status === 200 && (await db.collection("user").findOne({ email: pEmail })).artistVerified === true);
  check("removing a tick needs a reason -> 400", (await call("PATCH", `/users/${pid}/artist`, A, { verified: false })).status === 400);
  check("with a reason the tick goes", (await call("PATCH", `/users/${pid}/artist`, A, { verified: false, reason: "The proof of work was not theirs." })).status === 200 && (await db.collection("user").findOne({ email: pEmail })).artistVerified === false);
  check("open a shop for them", (await call("PATCH", `/users/${pid}/promote`, A)).status === 200);
  const P = await token(pEmail);
  const cat = await db.collection("categories").findOne({});
  const made = await call("POST", "/listings", P, { title: "Team tools test work", description: "A small test work for the shop tools, painted in ink and wash.", images: [{ url: "https://i.ibb.co/x/a.jpg", thumb: "https://i.ibb.co/x/a.jpg" }], price: 1500, categoryId: String(cat._id), kind: "original", medium: "Ink", widthCm: 20, heightCm: 30, framed: false, condition: "new", location: "Dhaka", deliveryFee: 100 });
  await call("PATCH", `/listings/${made.body.data?._id}/review`, A, { decision: "approve" });
  check("a shop's tick stays until the shop closes -> 409", (await call("PATCH", `/users/${pid}/artist`, A, { verified: false, reason: "Trying to remove a shop's tick." })).status === 409);
  check("closing a shop needs a reason -> 400", (await call("PATCH", `/users/${pid}/shop`, A, {})).status === 400);
  check("the team closes the shop", (await call("PATCH", `/users/${pid}/shop`, A, { reason: "The shop sold works that were not the artist's own." })).status === 200);
  const closedWork = await db.collection("listings").findOne({ sellerId: (await db.collection("user").findOne({ email: pEmail }))._id });
  check("its works leave public view", closedWork?.status === "rejected" && closedWork.shopClosed === true && (await call("GET", `/listings/${closedWork._id}`)).status === 404);
  check("reopening the shop brings them back", (await call("PATCH", `/users/${pid}/promote`, A)).status === 200 && (await db.collection("listings").findOne({ _id: closedWork._id })).status === "approved");
  await db.collection("listings").deleteMany({ sellerId: closedWork.sellerId });
} finally {
  if (studioId) {
    await db.collection("posts").deleteMany({ authorId: studioId });
    await db.collection("user").deleteOne({ _id: studioId });
  }
  await cleanup(async (ids) => {
    await db.collection("posts").deleteMany({ authorId: { $in: ids } });
    await db.collection("notifications").deleteMany({ userId: { $in: ids } });
    await db.collection("sellerApplications").deleteMany({ userId: { $in: ids } });
  });
  summary();
}
