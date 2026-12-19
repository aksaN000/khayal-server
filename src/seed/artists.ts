import { createHash } from "node:crypto";
import { type Db, ObjectId } from "mongodb";
import { identityOf } from "../module/post/model.js";
import type { AppreciationDoc, CommentDoc, FollowDoc, ListingDoc, PostDoc, UserDoc } from "../types/index.js";
import { SAMPLE_PHOTOS } from "./photos.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MEDIA = "https://aksan000.github.io/khayal-media/art/community";
const stableId = (value: string) => new ObjectId(createHash("sha256").update(value).digest("hex").slice(0, 24));
const pick = (key: string, salt: string, n: number) => parseInt(createHash("sha256").update(`${key}:${salt}`).digest("hex").slice(0, 8), 16) % n;

const NEW_ARTISTS = [
  {
    key: "rokeya",
    name: "Rokeya Begum",
    city: "Mymensingh",
    verified: true,
    bio: "Retired school teacher. I draw every morning in a small sketchbook: the garden, the rickshaws outside the gate, and copies of old masters to learn from them.",
  },
  {
    key: "tanvir",
    name: "Tanvir Ahmed",
    city: "Dhaka",
    verified: false,
    bio: "Second-year fine art student in Dhaka. Charcoal, ink and too many unfinished canvases.",
  },
  {
    key: "sumaiya",
    name: "Sumaiya Khan",
    city: "Chattogram",
    verified: false,
    bio: "Learning the potter's wheel at an evening class and painting on weekends. Mostly learning what not to do.",
  },
];

type Who = { by: string; as?: "self" | "studio" };
type Img = { photo: string; label?: string; alt: string } | { work: string; label?: string };
type Plan = Who & {
  key: string;
  kind: PostDoc["kind"];
  custom?: string;
  hours: number;
  caption: string;
  images?: Img[];
  link?: string;
  pinned?: boolean;
  edited?: boolean;
};

const PLANS: Plan[] = [
  {
    key: "shilpa-pair",
    by: "shilpa",
    as: "studio",
    kind: "finished",
    hours: 20,
    caption: "Two prints from the same hand, side by side from our new run. Open them in Compare and you can see how differently the same blue was cut a few years apart.",
    images: [{ work: "pair:0", label: "The earlier print" }, { work: "pair:1", label: "The later print" }],
  },
  {
    key: "alo-open-studio",
    by: "alo",
    as: "studio",
    kind: "other",
    custom: "studio life",
    hours: 44,
    caption: "Saturday open studio. A painter who visits on weekends set up by the window and stayed until the light went. (Photos: Burst, CC0)",
    images: [
      { photo: "easel-studio-wide", label: "Morning", alt: "A painter at an easel by a tall window in a studio" },
      { photo: "easel-studio-close", label: "Afternoon", alt: "The same painter working closer to the canvas" },
    ],
  },
  {
    key: "nodi-boat",
    by: "nodi",
    as: "studio",
    kind: "thought",
    hours: 70,
    caption: "This is the light we chase whenever we print a river scene. A boat on the Shitalakshya, photographed by Harrison Forman in the middle of the last century and now in the public domain.",
    images: [{ photo: "boat-shitalakshya", alt: "A small sailing boat on a wide, calm river" }],
  },
  {
    key: "rong-strokes",
    by: "rong",
    as: "studio",
    kind: "other",
    custom: "studio life",
    hours: 96,
    caption: "Every calligraphy day here starts with plain strokes before a single letter. This free photo from rawpixel shows the same habit. (Photo: rawpixel, CC0)",
    images: [{ photo: "brush-calligraphy", alt: "A hand holding a brush over paper during calligraphy practice" }],
  },
  {
    key: "tahmina-pen",
    by: "rong",
    as: "self",
    kind: "thought",
    hours: 150,
    caption: "My grandfather used to say a reed pen should be cut for the hand, not for the letter. It took me twenty years to understand what he meant.",
  },
  {
    key: "nadia-new",
    by: "nadia",
    kind: "finished",
    hours: 8,
    caption: "New in my shop: a print after a public-domain watercolour. I hand-finish the last washes on every sheet, so no two in the edition are quite the same.",
    images: [{ work: "nadia:0" }],
    link: "nadia:0",
    pinned: true,
  },
  {
    key: "nadia-colours",
    by: "nadia",
    kind: "process",
    hours: 30,
    caption: "Getting the colours ready for the next run of hand-finished prints. Laying out first, then the big sky wash. (Photos: rawpixel, CC0)",
    images: [
      { photo: "palette-rainbow", label: "Laying out the colours", alt: "A watercolour palette with bright pans of colour" },
      { photo: "palette-brush", label: "Mixing the sky wash", alt: "A brush resting in a jar beside a well-used watercolour box" },
    ],
  },
  {
    key: "nadia-second",
    by: "nadia",
    kind: "other",
    custom: "new in the shop",
    hours: 110,
    caption: "Another sheet from the watercolour edition, now framed in pale oak. The paper takes the colour beautifully.",
    images: [{ work: "nadia:1" }],
    link: "nadia:1",
  },
  {
    key: "nadia-patience",
    by: "nadia",
    kind: "thought",
    hours: 200,
    caption: "Copying a master teaches you patience more than technique. You cannot hurry a wash that someone else took a whole afternoon to lay.",
    edited: true,
  },
  {
    key: "rokeya-copy",
    by: "rokeya",
    kind: "sketch",
    hours: 14,
    caption: "Spent the morning copying this drawing into my sketchbook. Here is the original, which is in the public domain; mine is still very wobbly.",
    images: [{ work: "drawing:0" }],
  },
  {
    key: "rokeya-paper",
    by: "rokeya",
    kind: "thought",
    hours: 60,
    caption: "At sixty-three I finally bought proper paper instead of the backs of old exam scripts. The first page felt too good to draw on.",
  },
  {
    key: "rokeya-class",
    by: "rokeya",
    kind: "other",
    custom: "class notes",
    hours: 130,
    caption: "Notes from the community drawing class at the library: draw the spaces between things, not the things. Half the room understood at once, the other half needed a week.",
  },
  {
    key: "rokeya-brushes",
    by: "rokeya",
    kind: "thought",
    hours: 260,
    caption: "Someone asked what brushes I use. These look like mine, only cleaner. (Photo: Negative Space, CC0)",
    images: [{ photo: "brushes-glass", alt: "A glass holding a few paintbrushes on a bright table" }],
  },
  {
    key: "tanvir-walls",
    by: "tanvir",
    kind: "visit",
    hours: 26,
    caption: "Walked past the walls near the Central Shaheed Minar while they were being painted for Ekushe February. Faces, branches and letters, all done by hand. (Photos: Press Information Department, public domain)",
    images: [
      { photo: "alpana-shaheed-minar-1", label: "Colour going on", alt: "A painter filling in a colourful mural on a white wall" },
      { photo: "alpana-shaheed-minar-2", label: "Faces in black and white", alt: "A black and white mural of many faces on a curved wall" },
      { photo: "alpana-shaheed-minar-3", label: "Branches and flowers", alt: "A woman painting black branches and red flowers on a wall" },
    ],
  },
  {
    key: "tanvir-price",
    by: "tanvir",
    kind: "thought",
    hours: 80,
    caption: "Question for the working artists here: how did you decide the price of the first piece you ever sold? I keep going from too low to too high.",
  },
  {
    key: "tanvir-life",
    by: "tanvir",
    kind: "other",
    custom: "class notes",
    hours: 170,
    caption: "Life drawing today: forty two-minute poses. My hand was faster by the end, my eyes were not.",
  },
  {
    key: "sumaiya-wheel",
    by: "sumaiya",
    kind: "other",
    custom: "class notes",
    hours: 18,
    caption: "The four stages our wheel teacher kept repeating this week. These are photos from a class like ours (rawpixel, CC0); mine all collapsed at stage three.",
    images: [
      { photo: "pottery-pulling", label: "Centring the clay", alt: "Two hands pressing a lump of clay on a spinning wheel" },
      { photo: "pottery-opening", label: "Opening", alt: "Hands with a sponge opening a low cylinder of clay" },
      { photo: "pottery-finishing", label: "Pulling up the walls", alt: "Hands raising the walls of a clay cylinder" },
      { photo: "pottery-centring", label: "Shaping the bowl", alt: "A finished small clay bowl on the wheel" },
    ],
  },
  {
    key: "sumaiya-question",
    by: "sumaiya",
    kind: "thought",
    hours: 90,
    caption: "Is pottery welcome on Khayal, or is it only for paintings and prints? I would love to share my wonky bowls.",
  },
  {
    key: "shuvo-outside",
    by: "shuvo",
    kind: "thought",
    hours: 36,
    caption: "One day I want to paint outside like this, with the whole landscape as the studio. (Photo: US Bureau of Land Management, public domain)",
    images: [{ photo: "plein-air-painter", alt: "A painter at an easel outdoors among red rocks" }],
  },
  {
    key: "shuvo-bus",
    by: "shuvo",
    kind: "sketch",
    hours: 120,
    caption: "Bus sketch number forty. A man asleep against the window, a basket of guavas on his lap. Drew him in the time between two stops.",
  },
  {
    key: "mitu-table",
    by: "mitu",
    kind: "thought",
    hours: 50,
    caption: "My table the night before I sent my shop application. This free photo is not mine, but my table looks exactly like it. (Photo: Khara Woods, CC0)",
    images: [{ photo: "brushes-studio-jar", alt: "A crowded studio table with jars of brushes and paint tins" }],
  },
  {
    key: "arif-tea",
    by: "arif",
    kind: "process",
    hours: 76,
    caption: "Tea garden at six in the morning, before the pickers arrive. The greens on my palette never look this much like the real thing. (Photo: Mike Petrucci, CC0)",
    images: [{ photo: "palette-mixing", alt: "A palette full of mixed paint colours with a brush" }],
  },
  {
    key: "farhana-students",
    by: "farhana",
    kind: "thought",
    hours: 100,
    caption: "My students drew the river today. Not one of them drew it blue. Brown, silver, green, one drew it black with stars. They see better than I do.",
  },
  {
    key: "shilpa-paper",
    by: "shilpa",
    as: "studio",
    kind: "other",
    custom: "material test",
    hours: 140,
    caption: "We tested three papers for the new botanical run: a bright white, a warm natural and a heavy cotton rag. The cotton rag won; the greens stopped looking printed.",
  },
  {
    key: "nodi-rivers",
    by: "nodi",
    as: "studio",
    kind: "visit",
    hours: 190,
    caption: "Two river views from the same century, both in our edition now. One is all weather, the other all calm. Which would you hang in a bedroom?",
    images: [{ work: "river:0" }, { work: "river:1" }],
  },
];

const THREADS: { post: string; by: string; asStudio?: boolean; text: string; hours: number; reply?: { by: string; asStudio?: boolean; text: string; hours: number } }[] = [
  { post: "tanvir-price", by: "nadia", text: "Count the hours and the materials, then ask what you would feel happy to receive. If you would be sad to let it go, the price is too low.", hours: 70, reply: { by: "tanvir", text: "That last line is going on my wall. Thank you.", hours: 66 } },
  { post: "tanvir-price", by: "rong", text: "My first sale was to a cousin for the price of a dinner. Start somewhere and raise it as people come back.", hours: 64 },
  { post: "sumaiya-question", by: "rong", asStudio: true, text: "Very welcome. Share the wonky ones too; those are the interesting ones.", hours: 85, reply: { by: "sumaiya", text: "Then expect a lot of wonky bowls.", hours: 80 } },
  { post: "sumaiya-wheel", by: "rokeya", text: "Stage three is where my clay always gave up too. Keep your elbows on your knees.", hours: 12 },
  { post: "rokeya-copy", by: "shuvo", text: "Wobbly lines have more life. Please share the sketchbook page next time.", hours: 10, reply: { by: "rokeya", text: "Next time, I promise.", hours: 8 } },
  { post: "nadia-new", by: "mehjabin", text: "Is the hand-finishing different on every sheet? I would love to see two side by side.", hours: 6, reply: { by: "nadia", text: "Yes, every sheet. I will post two from the edition together this week.", hours: 5 } },
  { post: "tanvir-walls", by: "lamia", text: "Thank you for sharing these. I walk past every February and still stop each time.", hours: 20 },
  { post: "alo-open-studio", by: "tanvir", text: "Is the open studio for anyone? I would love to come and draw.", hours: 40, reply: { by: "alo", asStudio: true, text: "Anyone is welcome on Saturdays from ten. Bring your own paper.", hours: 38 } },
  { post: "nodi-rivers", by: "priya", text: "The calm one for a bedroom, the stormy one for the stairs.", hours: 180 },
  { post: "farhana-students", by: "rokeya", text: "Children always see the river as it is, not as we were taught it should be.", hours: 95 },
  { post: "shuvo-outside", by: "arif", text: "Come to the tea gardens one morning. The landscape really is the studio there.", hours: 30 },
  { post: "nadia-colours", by: "sumaiya", text: "Do you mix all your colours before you start, or as you go?", hours: 25, reply: { by: "nadia", text: "The big washes before, the small touches as I go. Washes do not wait for you.", hours: 22 } },
];

export async function seedArtists(db: Db, now: number) {
  const users = db.collection<UserDoc>("user");
  const listings = db.collection<ListingDoc>("listings");
  const posts = db.collection<PostDoc>("posts");
  const comments = db.collection<CommentDoc>("comments");
  const appreciations = db.collection<AppreciationDoc>("appreciations");
  const follows = db.collection<FollowDoc>("follows");

  for (const artist of NEW_ARTISTS) {
    await users.updateOne(
      { _id: stableId(`artist:${artist.key}`) },
      {
        $set: {
          name: artist.name,
          email: `${artist.key}.artist@sample.khayal.art`,
          city: artist.city,
          bio: artist.bio,
          image: null,
          role: "user",
          sellerStatus: null,
          makesArt: true,
          artistVerified: artist.verified,
          isBanned: false,
          hidden: false,
          seed: true,
          updatedAt: new Date(now),
        },
        $setOnInsert: { createdAt: new Date(now - (40 + pick(artist.key, "joined", 60)) * DAY), emailVerified: false, followerCount: 0, followingCount: 0 },
      },
      { upsert: true },
    );
  }

  const byKey = new Map<string, UserDoc>();
  const emails: Record<string, string> = {
    rong: "rong.studio@sample.khayal.art",
    nodi: "nodi.studio@sample.khayal.art",
    shilpa: "shilpa.studio@sample.khayal.art",
    alo: "alo.studio@sample.khayal.art",
    nadia: "nadia.artist@sample.khayal.art",
    shuvo: "shuvo.collector@sample.khayal.art",
    mitu: "mitu.applicant@sample.khayal.art",
    arif: "arif.applicant@sample.khayal.art",
    farhana: "farhana.applicant@sample.khayal.art",
    mehjabin: "mehjabin.collector@sample.khayal.art",
    lamia: "lamia.collector@sample.khayal.art",
    priya: "priya.collector@sample.khayal.art",
    nabila: "nabila.collector@sample.khayal.art",
    demo: "demo.user@khayal.art",
    ...Object.fromEntries(NEW_ARTISTS.map((artist) => [artist.key, `${artist.key}.artist@sample.khayal.art`])),
  };
  for (const [key, email] of Object.entries(emails)) {
    const user = await users.findOne({ email });
    if (user) byKey.set(key, user);
  }

  const works = new Map<string, ListingDoc>();
  const nadia = byKey.get("nadia");
  if (nadia) (await listings.find({ sellerId: nadia._id, status: "approved" }).sort({ views: -1 }).limit(2).toArray()).forEach((work, i) => works.set(`nadia:${i}`, work));
  const drawing = await listings.findOne({ seed: true, status: "approved", "category.slug": "drawing-and-sketch" }, { sort: { views: -1 } });
  if (drawing) works.set("drawing:0", drawing);
  (await listings.find({ seed: true, status: "approved", "category.slug": "rivers-and-boats" }).sort({ views: -1 }).limit(2).toArray()).forEach((work, i) => works.set(`river:${i}`, work));
  const shilpa = byKey.get("shilpa");
  if (shilpa) {
    const byArtist = await listings
      .aggregate<{ _id: string; ids: ObjectId[] }>([
        { $match: { sellerId: shilpa._id, status: "approved", "category.slug": "woodblock-prints" } },
        { $group: { _id: "$original.artist", ids: { $push: "$_id" } } },
        { $match: { "ids.1": { $exists: true } } },
        { $limit: 1 },
      ])
      .toArray();
    if (byArtist[0]) for (const [i, id] of byArtist[0].ids.slice(0, 2).entries()) works.set(`pair:${i}`, (await listings.findOne({ _id: id }))!);
  }

  const photo = (slug: string) => SAMPLE_PHOTOS.find((item) => item.slug === slug)!;
  const imageFor = (img: Img) => {
    if ("photo" in img) {
      const p = photo(img.photo);
      return { url: `${MEDIA}/${p.slug}.webp`, thumb: `${MEDIA}/sm/${p.slug}.webp`, width: p.width, height: p.height, alt: img.alt, ...(img.label ? { label: img.label } : {}) };
    }
    const work = works.get(img.work);
    if (!work) return null;
    const image = work.images[0];
    return { url: image.url, thumb: image.thumb, width: image.width, height: image.height, alt: `${work.title}, after ${work.original?.artist ?? "the original"}`, ...(img.label ? { label: img.label } : {}) };
  };

  const postIds = new Map<string, ObjectId>();
  const rows: PostDoc[] = [];
  for (const plan of PLANS) {
    const author = byKey.get(plan.by);
    if (!author) continue;
    const as = plan.as ?? "self";
    const images = (plan.images ?? []).map(imageFor);
    if (images.some((image) => image === null)) continue;
    const linked = plan.link ? works.get(plan.link) : undefined;
    const id = stableId(`post:artist:${plan.key}`);
    postIds.set(plan.key, id);
    const at = new Date(now - plan.hours * HOUR);
    rows.push({
      _id: id,
      authorId: author._id,
      author: identityOf(author, as),
      postedAs: identityOf(author, as).type === "studio" ? "studio" : "self",
      kind: plan.kind,
      customKind: plan.custom ?? null,
      caption: plan.caption,
      images: images as PostDoc["images"],
      linkedListingId: linked?._id ?? null,
      linkedListing: linked ? { title: linked.title, price: linked.price, image: linked.images[0].thumb ?? linked.images[0].url, status: linked.status } : null,
      appreciationCount: 0,
      commentCount: 0,
      views: 25 + pick(plan.key, "views", 260),
      pinned: Boolean(plan.pinned),
      editedAt: plan.edited ? new Date(at.getTime() + 3 * HOUR) : null,
      isHidden: false,
      hiddenReason: null,
      seed: true,
      createdAt: at,
      updatedAt: at,
    });
  }
  if (rows.length) await posts.insertMany(rows);

  const commentRows: CommentDoc[] = [];
  const commentAuthor = (user: UserDoc, asStudio?: boolean) => {
    const identity = identityOf(user, asStudio ? "studio" : "self");
    return { name: identity.name, image: identity.image, isArtist: identity.isArtist, ...(identity.type === "studio" ? { asStudio: true } : {}) };
  };
  for (const [i, thread] of THREADS.entries()) {
    const postId = postIds.get(thread.post);
    const author = byKey.get(thread.by);
    if (!postId || !author) continue;
    const top: CommentDoc = { _id: stableId(`comment:artist:${i}`), targetType: "post", targetId: postId, authorId: author._id, author: commentAuthor(author, thread.asStudio), parentId: null, text: thread.text, isHidden: false, seed: true, createdAt: new Date(now - thread.hours * HOUR) };
    commentRows.push(top);
    const replier = thread.reply ? byKey.get(thread.reply.by) : undefined;
    if (thread.reply && replier) {
      commentRows.push({ _id: stableId(`comment:artist:${i}:reply`), targetType: "post", targetId: postId, authorId: replier._id, author: commentAuthor(replier, thread.reply.asStudio), parentId: top._id, text: thread.reply.text, isHidden: false, seed: true, createdAt: new Date(now - thread.reply.hours * HOUR) });
    }
  }
  if (commentRows.length) await comments.insertMany(commentRows);

  const fans = ["demo", "mehjabin", "lamia", "priya", "nabila", "shuvo", "rokeya", "tanvir", "sumaiya", "nadia", "mitu", "arif"].map((key) => byKey.get(key)).filter(Boolean) as UserDoc[];
  const appreciationRows: AppreciationDoc[] = [];
  for (const post of rows) {
    const count = 2 + pick(String(post._id), "likes", 8);
    fans.filter((fan) => !fan._id.equals(post.authorId)).slice(0, count).forEach((fan, j) => {
      appreciationRows.push({ _id: stableId(`appr:artist:${String(post._id)}:${String(fan._id)}`), userId: fan._id, targetType: "post", targetId: post._id, seed: true, createdAt: new Date(post.createdAt.getTime() + (j + 1) * HOUR) });
    });
  }
  if (appreciationRows.length) await appreciations.insertMany(appreciationRows);

  for (const post of rows) {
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

  const followPairs: [string, string, number][] = [
    ["demo", "nadia", 90], ["demo", "rokeya", 60], ["demo", "tanvir", 30],
    ["mehjabin", "nadia", 120], ["priya", "nadia", 100], ["lamia", "tanvir", 50], ["nabila", "rokeya", 70],
    ["rokeya", "shuvo", 200], ["shuvo", "rokeya", 190], ["tanvir", "nadia", 80], ["sumaiya", "rokeya", 40],
    ["nadia", "rong", 300], ["rong", "nadia", 280], ["tanvir", "rong", 150], ["sumaiya", "alo", 60], ["arif", "nadia", 45],
  ];
  const followRows: FollowDoc[] = [];
  for (const [from, to, days] of followPairs) {
    const follower = byKey.get(from);
    const following = byKey.get(to);
    if (!follower || !following || follower.hidden || following.hidden) continue;
    const exists = await follows.countDocuments({ followerId: follower._id, followingId: following._id }, { limit: 1 });
    if (!exists) followRows.push({ _id: stableId(`follow:artist:${from}:${to}`), followerId: follower._id, followingId: following._id, seed: true, createdAt: new Date(now - days * HOUR) });
  }
  if (followRows.length) {
    await follows.bulkWrite(followRows.map((row) => ({ updateOne: { filter: { followerId: row.followerId, followingId: row.followingId }, update: { $setOnInsert: row }, upsert: true } })));
  }

  const allFollows = await follows.aggregate<{ _id: ObjectId; n: number }>([{ $group: { _id: "$followingId", n: { $sum: 1 } } }]).toArray();
  const allFollowing = await follows.aggregate<{ _id: ObjectId; n: number }>([{ $group: { _id: "$followerId", n: { $sum: 1 } } }]).toArray();
  await users.updateMany({}, { $set: { followerCount: 0, followingCount: 0 } });
  for (const row of allFollows) await users.updateOne({ _id: row._id }, { $set: { followerCount: row.n } });
  for (const row of allFollowing) await users.updateOne({ _id: row._id }, { $set: { followingCount: row.n } });

  return { artists: NEW_ARTISTS.length, posts: rows.length, comments: commentRows.length, follows: followRows.length };
}
