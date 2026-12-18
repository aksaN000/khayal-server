import { createHash } from "node:crypto";
import { type Db, ObjectId } from "mongodb";
import type { AppreciationDoc, CommentDoc, FollowDoc, ListingDoc, NotificationDoc, OrderDoc, PostDoc, ReportDoc, UserDoc } from "../types/index.js";

const HOUR = 60 * 60 * 1000;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const stableId = (value: string) => new ObjectId(hash(value).slice(0, 24));

type Studio = "rong" | "nodi" | "shilpa" | "alo";

const STUDIO_POSTS: { studio: Studio; kind: PostDoc["kind"]; hours: number; caption: string; category: string; link?: boolean; framed?: boolean }[] = [
  { studio: "rong", kind: "process", hours: 5, category: "calligraphy", link: true, caption: "Proofing a new calligraphy edition today. The gold in the border kept printing too warm, so we made three proofs before it matched the museum scan. Edition of 25, numbered by hand." },
  { studio: "shilpa", kind: "finished", hours: 19, category: "woodblock-prints", link: true, caption: "Fresh from the printer: a woodblock edition on heavy cotton paper. The blues came out exactly as deep as the original. Each one is checked under daylight before it is signed." },
  { studio: "alo", kind: "process", hours: 30, category: "landscapes", framed: true, caption: "Cutting mats for this week's framed prints. A wider mat gives a small landscape room to breathe, so we leave at least 6 cm on every side." },
  { studio: "nodi", kind: "thought", hours: 44, category: "maps-and-charts", caption: "Why we only print from public-domain museum scans: the originals belong to everyone, and the museums share them freely. Our work is the care in between: cleaning the scan, matching colour, choosing paper." },
  { studio: "rong", kind: "finished", hours: 70, category: "calligraphy", link: true, caption: "A quiet one for a reading corner. Ink on paper, centuries old, now printed on cotton rag so it can live on a wall in Rajshahi." },
  { studio: "nodi", kind: "process", hours: 96, category: "textile-art", caption: "Packing day. Corner guards, two layers of board, a handwritten note, and a photo of the parcel for the buyer before it leaves with the courier." },
  { studio: "nodi", kind: "finished", hours: 130, category: "rivers-and-boats", link: true, framed: true, caption: "Light on water never gets old. This river scene is one of our favourites from the new batch, framed in natural wood." },
  { studio: "shilpa", kind: "visit", hours: 170, category: "botanical", caption: "Spent the afternoon reading about how botanical artists worked from living specimens. Every leaf in prints like this one was drawn from life, often over many days." },
  { studio: "rong", kind: "sketch", hours: 210, category: "drawing-and-sketch", caption: "Testing paper for a charcoal-study edition. The smoother sheet kept the faint grey lines, so that is the one we will use." },
  { studio: "alo", kind: "thought", hours: 300, category: "still-life", caption: "A reminder that a print never replaces the original. It lets a work you love live with you, and points back to the museum that keeps it safe." },
];

const MEMBER_POSTS: { buyer: string; hours: number; caption: string }[] = [
  { buyer: "mehjabin", hours: 26, caption: "It arrived and it is even softer in person. Hung above the sofa, with the morning light on it. Thank you to the studio for the careful packing." },
  { buyer: "tanjim", hours: 80, caption: "First artwork I have ever bought. I measured the wall three times before choosing the size. No regrets." },
  { buyer: "priya", hours: 150, caption: "Moved this print from the hallway to my study, and the whole room feels calmer." },
];

const WORD_POSTS: { by: string; kind: PostDoc["kind"]; hours: number; caption: string }[] = [
  { by: "nabila", kind: "visit", hours: 12, caption: "Went to a small group show in Dhanmondi this evening. A row of tiny rain studies in watercolour, each the size of a postcard. I stood in front of them far longer than I expected." },
  { by: "studio:rong", kind: "thought", hours: 36, caption: "Question for the people who collect calligraphy: do you hang it at eye level like a painting, or a little higher so it reads like a line of text? We keep going back and forth." },
  { by: "shuvo", kind: "thought", hours: 58, caption: "Rainy afternoon, sketchbook open, nothing good coming out. Some days the practice is just showing up." },
  { by: "demo", kind: "thought", hours: 110, caption: "I used to think art was something you go and see once a year. Following a few studios here has made it part of my week. Thank you to everyone who shares their process." },
  { by: "lamia", kind: "visit", hours: 190, caption: "Took my nephew to see an exhibition of children's paintings at his school. The bravest colours in the room were all by seven year olds." },
];

const COMMENTS = [
  "The colours are beautiful. Is the frame natural oak?",
  "Lovely care in the details. Thank you for sharing the process.",
  "This would suit my hallway. Saving it for later.",
  "I did not know prints were checked under daylight. That is reassuring.",
  "Such a peaceful piece.",
  "How long does delivery to Sylhet usually take?",
  "The mat really makes a difference.",
  "Bookmarking this for when I move to the new flat.",
];

const REPLIES = ["Thank you! Yes, it is natural wood with a cream mat.", "Usually two to three days by courier. We send a tracking note the day it ships.", "Thank you for the kind words."];

export async function seedCommunity(db: Db, owners: Map<string, ObjectId>, now: number) {
  const users = db.collection<UserDoc>("user");
  const listings = db.collection<ListingDoc>("listings");
  const posts = db.collection<PostDoc>("posts");
  const comments = db.collection<CommentDoc>("comments");
  const appreciations = db.collection<AppreciationDoc>("appreciations");
  const follows = db.collection<FollowDoc>("follows");
  const reports = db.collection<ReportDoc>("reports");
  const notifications = db.collection<NotificationDoc & { seed?: boolean }>("notifications");
  const orders = db.collection<OrderDoc>("orders");

  const seededPosts = await posts.find({ seed: true }, { projection: { _id: 1 } }).toArray();
  await Promise.all([
    posts.deleteMany({ seed: true }),
    comments.deleteMany({ seed: true }),
    appreciations.deleteMany({ seed: true }),
    follows.deleteMany({ seed: true }),
    reports.deleteMany({ seed: true }),
    notifications.deleteMany({ seed: true }),
    comments.deleteMany({ targetType: "post", targetId: { $in: seededPosts.map((p) => p._id) } }),
  ]);

  const people = await users.find({ $or: [{ email: /\.collector@sample\.khayal\.art$/ }, { email: { $in: ["demo.user@khayal.art", "demo.artist@khayal.art"] } }] }).toArray();
  const byEmail = (email: string) => people.find((person) => person.email === email);
  const collector = (key: string) => (key === "demo" ? byEmail("demo.user@khayal.art") : byEmail(`${key}.collector@sample.khayal.art`));
  const collectors = people.filter((person) => person.email.endsWith(".collector@sample.khayal.art"));
  const demoUser = byEmail("demo.user@khayal.art");
  const studioUsers = new Map<Studio, UserDoc>();
  for (const key of ["rong", "nodi", "shilpa", "alo"] as Studio[]) {
    const id = owners.get(key);
    const user = id ? await users.findOne({ _id: id }) : null;
    if (user) studioUsers.set(key, user);
  }

  const spammerId = stableId("member:quickframes");
  await users.updateOne(
    { _id: spammerId },
    {
      $set: { name: "Quick Frames BD", email: "quickframes@sample.khayal.art", role: "user", isBanned: false, seed: true, updatedAt: new Date(now) },
      $setOnInsert: { image: null, city: "Dhaka", createdAt: new Date(now - 3 * 24 * HOUR), emailVerified: false, followerCount: 0, followingCount: 0 },
    },
    { upsert: true },
  );

  const followRows: FollowDoc[] = [];
  const addFollow = (follower: UserDoc | undefined, following: UserDoc | undefined, hours: number) => {
    if (!follower || !following || follower._id.equals(following._id)) return;
    followRows.push({ _id: stableId(`follow:${String(follower._id)}:${String(following._id)}`), followerId: follower._id, followingId: following._id, seed: true, createdAt: new Date(now - hours * HOUR) });
  };
  addFollow(demoUser, studioUsers.get("rong"), 400);
  addFollow(demoUser, studioUsers.get("nodi"), 380);
  addFollow(demoUser, studioUsers.get("alo"), 300);
  collectors.forEach((person, i) => {
    (["rong", "nodi", "shilpa", "alo"] as Studio[]).forEach((studio, j) => {
      if ((i + j) % 3 !== 2) addFollow(person, studioUsers.get(studio), 50 + i * 30 + j * 7);
    });
  });
  addFollow(studioUsers.get("rong"), studioUsers.get("nodi"), 600);
  addFollow(studioUsers.get("nodi"), studioUsers.get("rong"), 590);
  addFollow(collectors[0], collector("mehjabin"), 90);
  if (followRows.length) await follows.insertMany(followRows);

  const studioWorks = new Map<Studio, ListingDoc[]>();
  for (const [key, user] of studioUsers) {
    const works = await listings.find({ sellerId: user._id, status: { $in: ["approved", "sold"] } }).sort({ views: -1 }).toArray();
    studioWorks.set(key, works);
  }

  const postRows: PostDoc[] = [];
  const snapshot = (user: UserDoc) => {
    const isArtist = user.role === "seller" && user.sellerStatus === "approved";
    return { id: user._id, name: user.name, image: user.image ?? null, businessName: isArtist ? (user.businessName ?? null) : null, isArtist, city: user.city ?? null };
  };
  const usedWorks = new Set<string>();
  for (const [index, plan] of STUDIO_POSTS.entries()) {
    const user = studioUsers.get(plan.studio);
    const candidates = (studioWorks.get(plan.studio) ?? []).filter(
      (item) => item.category.slug === plan.category && !usedWorks.has(String(item._id)) && (!plan.link || item.status === "approved") && (plan.framed === undefined || item.framed === plan.framed),
    );
    const work = candidates[0];
    if (!user || !work) continue;
    usedWorks.add(String(work._id));
    const image = work.images[0];
    const at = new Date(now - plan.hours * HOUR);
    postRows.push({
      _id: stableId(`post:studio:${index}`),
      authorId: user._id,
      author: snapshot(user),
      kind: plan.kind,
      caption: plan.caption,
      images: [{ url: image.url, thumb: image.thumb, width: image.width, height: image.height, alt: `${work.title}, after ${work.original?.artist ?? "the original"}` }],
      linkedListingId: plan.link ? work._id : null,
      linkedListing: plan.link ? { title: work.title, price: work.price, image: image.thumb ?? image.url, status: work.status } : null,
      appreciationCount: 0,
      commentCount: 0,
      isHidden: false,
      hiddenReason: null,
      seed: true,
      createdAt: at,
      updatedAt: at,
    });
  }
  for (const [index, plan] of MEMBER_POSTS.entries()) {
    const user = collector(plan.buyer);
    if (!user) continue;
    const order = await orders.findOne({ buyerId: user._id, seed: true, status: "delivered" }, { sort: { deliveredAt: -1 } });
    const work = order ? await listings.findOne({ _id: order.listingId }) : null;
    if (!work) continue;
    const image = work.images[0];
    const at = new Date(now - plan.hours * HOUR);
    postRows.push({
      _id: stableId(`post:member:${index}`),
      authorId: user._id,
      author: snapshot(user),
      kind: "finished",
      caption: plan.caption,
      images: [{ url: image.url, thumb: image.thumb, width: image.width, height: image.height, alt: work.title }],
      linkedListingId: null,
      linkedListing: null,
      appreciationCount: 0,
      commentCount: 0,
      isHidden: false,
      hiddenReason: null,
      seed: true,
      createdAt: at,
      updatedAt: at,
    });
  }
  for (const [index, plan] of WORD_POSTS.entries()) {
    const user = plan.by.startsWith("studio:") ? studioUsers.get(plan.by.slice(7) as Studio) : collector(plan.by);
    if (!user) continue;
    const at = new Date(now - plan.hours * HOUR);
    postRows.push({
      _id: stableId(`post:words:${index}`),
      authorId: user._id,
      author: snapshot(user),
      kind: plan.kind,
      caption: plan.caption,
      images: [],
      linkedListingId: null,
      linkedListing: null,
      appreciationCount: 0,
      commentCount: 0,
      isHidden: false,
      hiddenReason: null,
      seed: true,
      createdAt: at,
      updatedAt: at,
    });
  }
  if (postRows.length) await posts.insertMany(postRows);

  const fans = [...collectors, ...(demoUser ? [demoUser] : [])];
  const appreciationRows: AppreciationDoc[] = [];
  postRows.forEach((post, i) => {
    const count = 2 + ((i * 5) % 7);
    fans.slice(0, count).forEach((fan, j) => {
      if (fan._id.equals(post.authorId)) return;
      appreciationRows.push({ _id: stableId(`appr:post:${String(post._id)}:${String(fan._id)}`), userId: fan._id, targetType: "post", targetId: post._id, seed: true, createdAt: new Date(post.createdAt.getTime() + (j + 1) * HOUR) });
    });
  });
  const popularWorks = await listings.find({ seed: true, status: "approved" }).sort({ views: -1 }).limit(16).toArray();
  popularWorks.forEach((work, i) => {
    fans.slice(0, 1 + (i % 5)).forEach((fan) => {
      appreciationRows.push({ _id: stableId(`appr:listing:${String(work._id)}:${String(fan._id)}`), userId: fan._id, targetType: "listing", targetId: work._id, seed: true, createdAt: new Date(now - (i + 2) * 6 * HOUR) });
    });
  });
  if (appreciationRows.length) await appreciations.insertMany(appreciationRows);

  const commentRows: CommentDoc[] = [];
  const asCommentAuthor = (user: UserDoc) => ({ name: user.businessName && user.role === "seller" ? user.businessName : user.name, image: user.image ?? null, isArtist: user.role === "seller" && user.sellerStatus === "approved" });
  postRows.slice(0, 8).forEach((post, i) => {
    const commenter = fans[(i * 3) % fans.length];
    if (!commenter || commenter._id.equals(post.authorId)) return;
    const at = new Date(post.createdAt.getTime() + 2 * HOUR);
    const top: CommentDoc = { _id: stableId(`comment:${String(post._id)}:0`), targetType: "post", targetId: post._id, authorId: commenter._id, author: asCommentAuthor(commenter), parentId: null, text: COMMENTS[i % COMMENTS.length], isHidden: false, seed: true, createdAt: at };
    commentRows.push(top);
    if (i % 2 === 0) {
      const owner = [...studioUsers.values(), ...collectors].find((user) => user._id.equals(post.authorId));
      if (owner) {
        commentRows.push({ _id: stableId(`comment:${String(post._id)}:1`), targetType: "post", targetId: post._id, authorId: owner._id, author: asCommentAuthor(owner), parentId: top._id, text: REPLIES[i % REPLIES.length], isHidden: false, seed: true, createdAt: new Date(at.getTime() + HOUR) });
      }
    }
  });
  popularWorks.slice(0, 5).forEach((work, i) => {
    const asker = collectors[(i + 2) % collectors.length];
    const studio = [...studioUsers.values()].find((user) => user._id.equals(work.sellerId));
    if (!asker) return;
    const at = new Date(now - (i + 1) * 20 * HOUR);
    const question: CommentDoc = { _id: stableId(`comment:listing:${String(work._id)}:0`), targetType: "listing", targetId: work._id, authorId: asker._id, author: asCommentAuthor(asker), parentId: null, text: i % 2 ? "How long does delivery to Sylhet usually take?" : "Is the frame natural oak?", isHidden: false, seed: true, createdAt: at };
    commentRows.push(question);
    if (studio) commentRows.push({ _id: stableId(`comment:listing:${String(work._id)}:1`), targetType: "listing", targetId: work._id, authorId: studio._id, author: asCommentAuthor(studio), parentId: question._id, text: REPLIES[i % 2 ? 1 : 0], isHidden: false, seed: true, createdAt: new Date(at.getTime() + 3 * HOUR) });
  });
  const spammer = await users.findOne({ _id: spammerId });
  const spamTarget = postRows[1];
  if (spammer && spamTarget) {
    commentRows.push({ _id: stableId("comment:spam"), targetType: "post", targetId: spamTarget._id, authorId: spammer._id, author: asCommentAuthor(spammer), parentId: null, text: "Cheapest frames in Dhaka!!! Message us on WhatsApp for wholesale prices, pay outside the site and save 20%", isHidden: false, seed: true, createdAt: new Date(now - 4 * HOUR) });
  }
  if (commentRows.length) await comments.insertMany(commentRows);

  for (const post of postRows) {
    await posts.updateOne(
      { _id: post._id },
      {
        $set: {
          appreciationCount: appreciationRows.filter((row) => row.targetId.equals(post._id)).length,
          commentCount: commentRows.filter((row) => row.targetId.equals(post._id)).length,
        },
      },
    );
  }
  const listingCounts = await listings.find({ seed: true }, { projection: { _id: 1 } }).toArray();
  for (const work of listingCounts) {
    const appreciated = appreciationRows.filter((row) => row.targetId.equals(work._id)).length;
    const commented = commentRows.filter((row) => row.targetId.equals(work._id)).length;
    await listings.updateOne({ _id: work._id }, { $set: { appreciationCount: appreciated, commentCount: commented } });
  }

  const reporter = collectors[1];
  if (reporter && spammer && spamTarget) {
    await reports.insertOne({
      _id: stableId("report:spam"),
      reporterId: reporter._id,
      reporter: { name: reporter.name },
      targetType: "comment",
      targetId: stableId("comment:spam"),
      reason: "scam",
      note: "They are asking people to pay outside Khayal.",
      snapshot: { text: commentRows.at(-1)!.text, image: null, authorId: spammer._id, authorName: spammer.name, link: `/posts/${String(spamTarget._id)}` },
      status: "open",
      action: null,
      resolvedBy: null,
      resolvedAt: null,
      seed: true,
      createdAt: new Date(now - 3 * HOUR),
    });
  }

  const allFollows = await follows.aggregate<{ _id: ObjectId; n: number }>([{ $group: { _id: "$followingId", n: { $sum: 1 } } }]).toArray();
  const allFollowing = await follows.aggregate<{ _id: ObjectId; n: number }>([{ $group: { _id: "$followerId", n: { $sum: 1 } } }]).toArray();
  await users.updateMany({}, { $set: { followerCount: 0, followingCount: 0 } });
  for (const row of allFollows) await users.updateOne({ _id: row._id }, { $set: { followerCount: row.n } });
  for (const row of allFollowing) await users.updateOne({ _id: row._id }, { $set: { followingCount: row.n } });

  const noteRows: (NotificationDoc & { seed: boolean })[] = [];
  const note = (userId: ObjectId, type: string, message: string, link: string, at: Date, read: boolean) =>
    noteRows.push({ _id: new ObjectId(), userId, type, message, link, read, createdAt: at, seed: true });
  const rong = studioUsers.get("rong");
  if (rong) {
    followRows.filter((row) => row.followingId.equals(rong._id)).slice(0, 4).forEach((row, i) => {
      const follower = [...collectors, ...(demoUser ? [demoUser] : []), ...studioUsers.values()].find((user) => user._id.equals(row.followerId));
      if (follower) note(rong._id, "follow_new", `${follower.name} started following you.`, `/people/${String(follower._id)}`, row.createdAt, i > 1);
    });
    commentRows.filter((row) => postRows.some((post) => post._id.equals(row.targetId) && post.authorId.equals(rong._id)) && !row.authorId.equals(rong._id)).forEach((row) => {
      note(rong._id, "comment", `${row.author.name} commented on your post.`, `/posts/${String(row.targetId)}`, row.createdAt, false);
    });
  }
  if (demoUser) {
    postRows.filter((post) => post.linkedListingId && followRows.some((row) => row.followerId.equals(demoUser._id) && row.followingId.equals(post.authorId))).slice(0, 3).forEach((post, i) => {
      note(demoUser._id, "new_work", `New from ${post.author.businessName ?? post.author.name}: "${post.linkedListing?.title}".`, `/listings/${String(post.linkedListingId)}`, post.createdAt, i > 0);
    });
  }
  const recentOrders = await orders.find({ seed: true, status: { $in: ["confirmed", "shipped"] } }).toArray();
  for (const order of recentOrders) {
    if (order.status === "confirmed" && order.paidAt) note(order.sellerId, "order_new", `New order: "${order.listing.title}" was paid. Please ship it within 5 days.`, `/dashboard/seller/sales?order=${String(order._id)}`, order.paidAt, false);
    if (order.status === "shipped" && order.shippedAt) note(order.buyerId, "order_shipped", `"${order.listing.title}" is on its way with ${order.courier}.`, `/dashboard/user/orders/${String(order._id)}`, order.shippedAt, false);
  }
  if (noteRows.length) await notifications.insertMany(noteRows);

  return { posts: postRows.length, comments: commentRows.length, appreciations: appreciationRows.length, follows: followRows.length };
}
