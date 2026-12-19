import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";
const tag = Date.now();
const email = `t.taste.${tag}@example.com`;
const uid = async (e) => String((await db.collection("user").findOne({ email: e }))._id);
try {
  await account(email);
  const T = await token(email);
  const me = await db.collection("user").findOne({ email });
  const cold = (await call("GET", "/follows/suggestions", T)).body.data;
  check("new account gets suggestions", cold.length >= 3);
  check("new account reasons are general", cold.every((s) => /Popular|Verified|New/.test(s.reason)));

  const mitu = await uid("mitu.applicant@sample.khayal.art");
  const post = await db.collection("posts").findOne({ authorId: (await db.collection("user").findOne({ email: "mitu.applicant@sample.khayal.art" }))._id });
  await call("POST", "/appreciations/toggle", T, { targetType: "post", targetId: String(post._id) });
  const s1 = (await call("GET", "/follows/suggestions", T)).body.data;
  check("appreciated artist suggested with reason", s1.some((s) => s._id === mitu && s.reason === "You appreciated their work"), JSON.stringify(s1.map((s) => [s.name, s.reason])));

  const botanical = await db.collection("listings").find({ seed: true, status: "approved", "category.slug": "botanical" }).limit(3).toArray();
  for (const work of botanical) await call("POST", `/wishlist/${work._id}`, T);
  const s2 = (await call("GET", "/follows/suggestions", T)).body.data;
  const shop = botanical[0].sellerId.toString();
  // likeness comes from image fingerprints, which a fresh database without Gemini does not have
  if (await db.collection("listings").countDocuments({ embedding: { $exists: true } }, { limit: 1 }))
    check("saving botanical works suggests a botanical studio", s2.some((s) => s._id === shop && /botanical/i.test(s.reason)), JSON.stringify(s2.map((s) => [s.businessName ?? s.name, s.reason])));

  const nodi = await uid("nodi.studio@sample.khayal.art");
  await call("POST", `/follows/${nodi}`, T);
  const s3 = (await call("GET", "/follows/suggestions?limit=8", T)).body.data;
  check("followed studio is no longer suggested", !s3.some((s) => s._id === nodi));
  check("friend-of-follow reason appears", s3.some((s) => /^Followed by Nodi Print Studio/.test(s.reason)), JSON.stringify(s3.map((s) => [s.businessName ?? s.name, s.reason])));

  await call("PATCH", "/users/me/settings", T, { personalize: false });
  const s4 = (await call("GET", "/follows/suggestions", T)).body.data;
  check("personalisation off gives general suggestions", s4.length > 0 && s4.every((s) => /Popular|Verified|New/.test(s.reason)));
  check("limit respected", (await call("GET", "/follows/suggestions?limit=2", T)).body.data.length === 2);
  check("self never suggested", ![...s1, ...s2, ...s3, ...s4].some((s) => s._id === String(me._id)));
  await call("POST", "/appreciations/toggle", T, { targetType: "post", targetId: String(post._id) });
} finally {
  await cleanup(async (ids) => {
    await db.collection("appreciations").deleteMany({ userId: { $in: ids } });
    await db.collection("follows").deleteMany({ followerId: { $in: ids } });
    await db.collection("notifications").deleteMany({ type: { $in: ["follow_new", "appreciation"] }, message: /t\.taste/ });
  });
  summary();
}
