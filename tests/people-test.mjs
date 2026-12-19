import { ObjectId } from "mongodb";
import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";
const tag = Date.now();
const app = { sellAs: "self", businessDescription: "I paint the rivers of Bangladesh in watercolour and ink on handmade paper.", nidOrDocument: "https://example.com/nid.jpg", authorshipProof: ["https://example.com/a.jpg", "https://example.com/b.jpg"] };
try {
  const admin = await account(`t.adm.${tag}@example.com`);
  await db.collection("user").updateOne({ email: admin }, { $set: { role: "admin" } });
  const A = await token(admin);
  const U = await token(await account(`t.user.${tag}@example.com`));
  const P = await token(await account(`t.pend.${tag}@example.com`, "seller"));
  const artistEmail = `t.signup.${tag}@example.com`;
  await fetch("http://localhost:3000/api/auth/sign-up/email", { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" }, body: JSON.stringify({ name: "Signup Artist", email: artistEmail, password: "Testpass1", accountType: "seller" }) });
  const signedUp = await db.collection("user").findOne({ email: artistEmail });
  check("signing up as an artist switches on I make art, nothing pending", signedUp?.makesArt === true && signedUp.role === "user" && !signedUp.sellerStatus);
  await db.collection("user").deleteOne({ email: artistEmail });
  await db.collection("account").deleteMany({ userId: signedUp?._id });

  check("profile me", (await call("GET", "/users/me", U)).body?.data?.email === `t.user.${tag}@example.com`);
  check("bad phone -> 400", (await call("PATCH", "/users/me", U, { phone: "123" })).status === 400);
  const up = await call("PATCH", "/users/me", U, { phone: "01712345678", city: "Khulna", businessName: "Sneaky" });
  check("profile update, seller fields ignored for explorer", up.body?.data?.city === "Khulna" && !up.body.data.businessName);

  const refused = await call("POST", "/seller-applications", U, app);
  check("an explorer cannot apply before switching on I make art", refused.status === 403 && /I make art/.test(refused.body.message));
  await call("PATCH", "/users/me", U, { makesArt: true });
  check("apply without proof -> 400", (await call("POST", "/seller-applications", U, { ...app, authorshipProof: [] })).status === 400);
  check("apply -> 201", (await call("POST", "/seller-applications", U, app)).status === 201);
  check("apply twice -> 409", (await call("POST", "/seller-applications", U, app)).status === 409);
  check("explorer cannot list applications -> 403", (await call("GET", "/seller-applications", U)).status === 403);
  const pending = (await call("GET", "/seller-applications?status=pending&limit=50", A)).body.data.items.find((x) => x.applicant.email === `t.user.${tag}@example.com`);
  check("admin sees pending application", Boolean(pending));
  check("reject needs reason -> 400", (await call("PATCH", `/seller-applications/${pending._id}/review`, A, { decision: "reject" })).status === 400);
  check("reject with reason", (await call("PATCH", `/seller-applications/${pending._id}/review`, A, { decision: "reject", reason: "Please add clearer studio photos." })).status === 200);
  const mine = (await call("GET", "/seller-applications/mine", U)).body.data;
  check("applicant sees rejection reason", mine.status === "rejected" && /clearer/.test(mine.rejectionReason));
  check("explorer stays user after rejection", (await db.collection("user").findOne({ email: `t.user.${tag}@example.com` })).role === "user");
  check("review twice -> 409", (await call("PATCH", `/seller-applications/${pending._id}/review`, A, { decision: "approve" })).status === 409);

  check("pending seller applies", (await call("POST", "/seller-applications", P, app)).status === 201);
  const p2 = (await call("GET", "/seller-applications?status=pending&limit=50", A)).body.data.items.find((x) => x.applicant.email === `t.pend.${tag}@example.com`);
  check("approve -> seller approved", (await call("PATCH", `/seller-applications/${p2._id}/review`, A, { decision: "approve" })).status === 200);
  const approved = await db.collection("user").findOne({ email: `t.pend.${tag}@example.com` });
  check("user is an approved seller under their own name", approved.role === "seller" && approved.sellerStatus === "approved" && !approved.businessName);

  const P2 = await token(`t.pend.${tag}@example.com`);
  const cats = (await call("GET", "/categories")).body.data;
  const l = await call("POST", "/listings", P2, { title: "River at dusk", description: "Watercolour of the river at dusk, painted on handmade paper.", images: [{ url: "https://example.com/w.jpg" }], price: 9000, categoryId: cats[0]._id, condition: "new", location: "Dhaka", medium: "Watercolour", widthCm: 40, heightCm: 30 });
  check("newly approved artist can list", l.status === 201);
  const lid = l.body.data._id;
  await call("PATCH", `/listings/${lid}/review`, A, { decision: "approve" });
  await call("PATCH", "/users/me", P2, { businessName: "Sneaky Studio", city: "Sylhet" });
  const snap = await db.collection("listings").findOne({ _id: new ObjectId(lid) });
  check("profile changes sync to listings; a person cannot give themselves a studio name", snap.seller.name === approved.name && snap.seller.city === "Sylhet" && !snap.seller.businessName);

  const uid = String(approved._id);
  check("admin user search", (await call("GET", `/users?search=t.pend.${tag}`, A)).body.data.meta.total === 1);
  check("admin user details", (await call("GET", `/users/${uid}`, A)).body.data.listingCount === 1);
  check("ban", (await call("PATCH", `/users/${uid}/ban`, A, { isBanned: true })).status === 200);
  check("banned artist's work hidden", (await call("GET", `/listings/${lid}`)).status === 404);
  check("banned user token refused -> 403", (await call("GET", "/users/me", P2)).status === 403);
  check("unban", (await call("PATCH", `/users/${uid}/ban`, A, { isBanned: false })).status === 200);
  check("work visible again", (await call("GET", `/listings/${lid}`)).status === 200);
  check("admin cannot ban self -> 400", (await call("PATCH", `/users/${(await db.collection("user").findOne({ email: admin }))._id}/ban`, A, { isBanned: true })).status === 400);
  const uu = (await db.collection("user").findOne({ email: `t.user.${tag}@example.com` }))._id;
  check("promote explorer", (await call("PATCH", `/users/${uu}/promote`, A)).body?.data?.sellerStatus === "approved");
} finally {
  await cleanup(async (ids) => {
    await db.collection("listings").deleteMany({ sellerId: { $in: ids } });
    await db.collection("sellerApplications").deleteMany({ userId: { $in: ids } });
  });
  summary();
}
