import { ObjectId } from "mongodb";
import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";

const tag = Date.now();
const E = { admin: `t.admin.${tag}@example.com`, artist: `t.artist.${tag}@example.com`, fan: `t.fan.${tag}@example.com`, other: `t.other.${tag}@example.com` };
const img = { url: "https://aksan000.github.io/khayal-media/art/cma-170892.webp", thumb: "https://aksan000.github.io/khayal-media/art/sm/cma-170892.webp", width: 800, height: 600 };
const notes = async (t) => (await call("GET", "/notifications", t)).body.data.items.map((n) => n.type);
try {
  await account(E.admin); await account(E.artist, "seller"); await account(E.fan); await account(E.other);
  await db.collection("user").updateOne({ email: E.admin }, { $set: { role: "admin" } });
  await db.collection("user").updateOne({ email: E.artist }, { $set: { sellerStatus: "approved", businessName: "Test Atelier", city: "Khulna" } });
  const T = {}; for (const [k, e] of Object.entries(E)) T[k] = await token(e);
  const ids = {}; for (const [k, e] of Object.entries(E)) ids[k] = String((await db.collection("user").findOne({ email: e }))._id);

  check("cannot follow yourself -> 400", (await call("POST", `/follows/${ids.fan}`, T.fan)).status === 400);
  check("follow -> 200", (await call("POST", `/follows/${ids.artist}`, T.fan)).body.data?.following === true);
  await call("POST", `/follows/${ids.artist}`, T.fan);
  const artistDoc = await db.collection("user").findOne({ email: E.artist });
  check("follow twice counts once", artistDoc.followerCount === 1);
  check("artist notified of follower", (await notes(T.artist)).includes("follow_new"));
  const prof = await call("GET", `/users/${ids.artist}/public`, T.fan);
  check("public profile shows following + count", prof.body.data?.following === true && prof.body.data.followerCount === 1 && prof.body.data.isArtist);
  check("admin profile is not public -> 404", (await call("GET", `/users/${ids.admin}/public`)).status === 404);

  check("short text-only post -> 400", (await call("POST", "/posts", T.artist, { caption: "Hello", images: [] })).status === 400);
  check("explorer cannot post -> 403", (await call("POST", "/posts", T.fan, { kind: "thought", caption: "A quiet thought about light on paper today." })).status === 403);
  check("switch on I make art -> 200", (await call("PATCH", "/users/me", T.fan, { makesArt: true })).status === 200);
  const words = await call("POST", "/posts", T.fan, { kind: "thought", caption: "A quiet thought about light on paper today." });
  check("text-only post by artist -> 201", words.status === 201 && words.body.data.images.length === 0 && words.body.data.author.type === "artist" && !words.body.data.author.isArtist, JSON.stringify(words.body).slice(0, 200));
  check("unverified artist cannot post as studio -> 403", [400, 403].includes((await call("POST", "/posts", T.fan, { postAs: "studio", kind: "thought", caption: "Posting as a studio I do not have." })).status));
  const asStudio = await call("POST", "/posts", T.artist, { postAs: "studio", kind: "thought", caption: "A note from the whole studio today." });
  check("verified seller posts as studio", asStudio.status === 201 && asStudio.body.data.author.type === "studio" && asStudio.body.data.author.name === "Test Atelier" && asStudio.body.data.postedAs === "studio");
  const asSelf = await call("POST", "/posts", T.artist, { kind: "thought", caption: "A note from me, not the studio." });
  check("verified seller posts as self", asSelf.status === 201 && asSelf.body.data.author.type === "artist" && asSelf.body.data.author.isArtist === true);
  const plain = await call("POST", "/posts", T.artist, { caption: "A post with no kind chosen at all." });
  check("no kind chosen -> general post", plain.status === 201 && plain.body.data.kind === "post");
  check("other without a name -> 400", (await call("POST", "/posts", T.artist, { kind: "other", caption: "Something of another kind entirely." })).status === 400);
  check("other with odd characters -> 400", (await call("POST", "/posts", T.artist, { kind: "other", customKind: "<script>", caption: "Something of another kind entirely." })).status === 400);
  const ck = [];
  for (const name of ["  Kiln   Day ", "KILN DAY", "kiln day"]) ck.push(await call("POST", "/posts", T.artist, { kind: "other", customKind: name, caption: "Firing the kiln again this week." }));
  check("custom kinds are cleaned to one name", ck.every((r) => r.status === 201 && r.body.data.customKind === "kiln day"), JSON.stringify(ck.map((r) => r.body.data?.customKind)));
  check("custom kind used 3 times is popular", (await call("GET", "/posts/kinds")).body.data.some((k) => k.label === "kiln day" && k.n >= 3));
  check("search finds a custom kind", (await call("GET", "/posts/kinds?q=kiln")).body.data[0]?.label === "kiln day");
  const kilnFeed = (await call("GET", "/posts/feed?tab=discover&kind=other&custom=kiln%20day")).body.data.items;
  check("filter by a custom kind", kilnFeed.length === 3 && kilnFeed.every((i) => i.post.customKind === "kiln day"));
  const studioFeed = (await call("GET", "/posts/feed?tab=discover&from=studio")).body.data.items;
  check("from=studio filter only studios", studioFeed.length > 0 && studioFeed.every((i) => i.type === "post" && i.post.author.type === "studio"));
  const artistFeed = (await call("GET", "/posts/feed?tab=discover&from=artist")).body.data.items;
  check("from=artist filter only artists", artistFeed.length > 0 && artistFeed.every((i) => i.type === "post" && i.post.author.type === "artist"));
  check("unknown from value is ignored -> 200", (await call("GET", "/posts/feed?tab=discover&from=member")).status === 200);
  const cat = await db.collection("categories").findOne({ slug: "botanical" });
  const work = await call("POST", "/listings", T.artist, { title: "Community test work", description: "A small study made only for the community tests.", images: [img], price: 3000, categoryId: String(cat._id), condition: "new", location: "Khulna", medium: "Gouache", widthCm: 20, heightCm: 30 });
  const workId = work.body.data._id;
  check("cannot link someone else's / pending work -> 400", (await call("POST", "/posts", T.artist, { caption: "Process", images: [img], linkedListingId: workId })).status === 400);
  await call("PATCH", `/listings/${workId}/review`, T.admin, { decision: "approve" });
  check("artist notified: work approved", (await notes(T.artist)).includes("listing_approved"));
  check("followers notified: new work", (await notes(T.fan)).includes("new_work"));
  check("approvedAt stored", Boolean((await db.collection("listings").findOne({ _id: (await db.collection("listings").findOne({ title: "Community test work" }))._id })).approvedAt));
  const p = await call("POST", "/posts", T.artist, { kind: "process", caption: "Second wash drying by the window.", images: [{ ...img, label: "Day 1" }], linkedListingId: workId });
  check("post with linked own work -> 201", p.status === 201 && p.body.data.linkedListing?.title === "Community test work", JSON.stringify(p.body).slice(0, 200));
  const postId = p.body.data._id;

  const feed = await call("GET", "/posts/feed?tab=following", T.fan);
  check("following feed has the post and the new work", feed.body.data.items.some((i) => i.type === "post" && i.post._id === postId) && feed.body.data.items.some((i) => i.type === "work" && i.work._id === workId));
  check("discover works without login", (await call("GET", "/posts/feed?tab=discover")).status === 200);
  check("profile posts list", (await call("GET", `/posts/feed?author=${ids.artist}`)).body.data.items.some((i) => i.post._id === postId));

  const ap = await call("POST", "/appreciations/toggle", T.fan, { targetType: "post", targetId: postId });
  check("appreciate -> count 1", ap.body.data?.appreciated === true && ap.body.data.count === 1);
  check("artist notified of appreciation", (await notes(T.artist)).includes("appreciation"));
  check("feed marks appreciated", (await call("GET", `/posts/${postId}`, T.fan)).body.data.appreciated === true);
  const ap2 = await call("POST", "/appreciations/toggle", T.fan, { targetType: "post", targetId: postId });
  check("appreciate again toggles off -> 0", ap2.body.data?.appreciated === false && ap2.body.data.count === 0);
  check("appreciate a work", (await call("POST", "/appreciations/toggle", T.fan, { targetType: "listing", targetId: workId })).body.data?.count === 1);

  const c1 = await call("POST", "/comments", T.fan, { targetType: "post", targetId: postId, text: "The blue is lovely." });
  check("comment -> 201", c1.status === 201);
  const r1 = await call("POST", "/comments", T.artist, { targetType: "post", targetId: postId, parentId: c1.body.data._id, text: "Thank you!" });
  check("reply threads under parent", r1.body.data?.parentId === c1.body.data._id);
  const r2 = await call("POST", "/comments", T.other, { targetType: "post", targetId: postId, parentId: r1.body.data._id, text: "Agreed." });
  check("reply to a reply stays one level deep", r2.body.data?.parentId === c1.body.data._id);
  check("fan notified of reply", (await notes(T.fan)).includes("comment_reply"));
  check("comment count = 3", (await db.collection("posts").findOne({ caption: "Second wash drying by the window." })).commentCount === 3);
  check("reply on another target -> 400", (await call("POST", "/comments", T.fan, { targetType: "listing", targetId: workId, parentId: c1.body.data._id, text: "x" })).status === 400);
  check("other cannot delete fan's comment -> 403", (await call("DELETE", `/comments/${c1.body.data._id}`, T.other)).status === 403);
  check("comment on a work", (await call("POST", "/comments", T.other, { targetType: "listing", targetId: workId, text: "Is it framed?" })).status === 201);

  check("cannot report own post -> 400", (await call("POST", "/reports", T.artist, { targetType: "post", targetId: postId, reason: "spam" })).status === 400);
  const rep = await call("POST", "/reports", T.other, { targetType: "comment", targetId: c1.body.data._id, reason: "abuse", note: "test" });
  check("report a comment -> 201", rep.status === 201);
  check("non-admin cannot list reports -> 403", (await call("GET", "/reports", T.fan)).status === 403);
  const rpt = await call("POST", "/reports", T.fan, { targetType: "post", targetId: postId, reason: "not-their-work" });
  const list = await call("GET", "/reports", T.admin);
  const postReport = list.body.data.items.find((r) => r.targetType === "post" && String(r.targetId) === postId);
  check("admin sees report with snapshot", rpt.status === 201 && postReport?.snapshot.text.includes("Second wash"));
  check("hide post -> 200", (await call("PATCH", `/reports/${postReport._id}`, T.admin, { action: "hide", note: "Testing hide" })).status === 200);
  check("hidden post gone for public -> 404", (await call("GET", `/posts/${postId}`)).status === 404);
  check("author still sees hidden post", (await call("GET", `/posts/${postId}`, T.artist)).status === 200);
  check("author notified it was hidden", (await notes(T.artist)).includes("content_hidden"));
  check("handled report cannot be handled again -> 409", (await call("PATCH", `/reports/${postReport._id}`, T.admin, { action: "dismiss" })).status === 409);
  // a hide can be undone
  check("a hidden post can be put back -> 200", (await call("PATCH", `/reports/${postReport._id}/restore`, T.admin)).status === 200);
  check("and is on view again", (await call("GET", `/posts/${postId}`)).status === 200);
  check("putting it back twice -> 409", (await call("PATCH", `/reports/${postReport._id}/restore`, T.admin)).status === 409);

  await db.collection("user").updateOne({ email: E.other }, { $set: { makesArt: true } });
  const p2 = await call("POST", "/posts", T.other, { kind: "thought", caption: "Visiting the Shilpakala show today.", images: [img] });
  const rep2 = await call("POST", "/reports", T.fan, { targetType: "post", targetId: p2.body.data._id, reason: "spam" });
  const rid = (await call("GET", "/reports", T.admin)).body.data.items.find((r) => String(r.targetId) === p2.body.data._id)._id;
  check("ban from report -> 200", rep2.status === 201 && (await call("PATCH", `/reports/${rid}`, T.admin, { action: "ban" })).status === 200);
  check("banned user's post hidden", (await call("GET", `/posts/${p2.body.data._id}`)).status === 404);
  check("banned user's comments hidden", !(await call("GET", `/comments?targetType=listing&targetId=${workId}`)).body.data.some((c) => c.text === "Is it framed?"));

  check("unfollow -> 200 and count 0", (await call("DELETE", `/follows/${ids.artist}`, T.fan)).status === 200 && (await db.collection("user").findOne({ email: E.artist })).followerCount === 0);
  // someone suspended (or hidden by Live mode) can still be unfollowed
  await call("POST", `/follows/${ids.artist}`, T.fan);
  await db.collection("user").updateOne({ email: E.artist }, { $set: { isBanned: true } });
  check("a suspended account can be unfollowed", (await call("DELETE", `/follows/${ids.artist}`, T.fan)).status === 200 && !(await db.collection("follows").findOne({ followingId: new ObjectId(ids.artist) })));
  await db.collection("user").updateOne({ email: E.artist }, { $set: { isBanned: false } });
  // a work's own story, from the posts linked to it
  const linked = await db.collection("posts").aggregate([{ $match: { linkedListingId: { $ne: null }, seed: true } }, { $group: { _id: "$linkedListingId", n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 1 }]).toArray();
  if (linked.length) {
    const story = (await call("GET", `/posts/about/${linked[0]._id}`)).body.data;
    check("a work's linked posts read oldest first", story.length === linked[0].n && story.every((post, i) => i === 0 || new Date(post.createdAt) >= new Date(story[i - 1].createdAt)));
  }
  check("a bad work id -> 400", (await call("GET", "/posts/about/nope")).status === 400);
} finally {
  await cleanup(async (uids) => {
    const postIds = (await db.collection("posts").find({ authorId: { $in: uids } }).toArray()).map((p) => p._id);
    const listingIds = (await db.collection("listings").find({ sellerId: { $in: uids } }).toArray()).map((l) => l._id);
    await db.collection("comments").deleteMany({ $or: [{ authorId: { $in: uids } }, { targetId: { $in: [...postIds, ...listingIds] } }] });
    await db.collection("appreciations").deleteMany({ $or: [{ userId: { $in: uids } }, { targetId: { $in: [...postIds, ...listingIds] } }] });
    await db.collection("reports").deleteMany({ $or: [{ reporterId: { $in: uids } }, { targetId: { $in: [...postIds, ...listingIds, ...uids] } }] });
    await db.collection("posts").deleteMany({ authorId: { $in: uids } });
    await db.collection("follows").deleteMany({ $or: [{ followerId: { $in: uids } }, { followingId: { $in: uids } }] });
    await db.collection("listings").deleteMany({ sellerId: { $in: uids } });
    await db.collection("notifications").deleteMany({ userId: { $in: uids } });
  });
  summary();
}
