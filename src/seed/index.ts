import "dotenv/config";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { type Db, ObjectId } from "mongodb";
import { closeDB, connectDB } from "../config/db.js";
import { takeDemoSnapshot } from "../module/maintenance/demoReset.js";
import { seedDemoExtras } from "./demoExtras.js";
import { seedCustomPieces } from "./customPieces.js";
import { seedWeekViews } from "./views.js";
import { seedCollections } from "./collections.js";
import { siteMode } from "../module/site/model.js";
import { coloursOf, type Swatch } from "../utils/colour.js";
import { applySiteMode } from "../module/site/service.js";
import type { CategoryDoc, ListingDoc, StudioPermission, UserDoc } from "../types/index.js";
import { SEED_CATEGORIES } from "./categories.js";
import { seedInbox } from "./inbox.js";
import { seedArtists } from "./artists.js";
import { alignJoinDates } from "./joinDates.js";
import { seedMessages } from "./messages.js";
import { seedShows } from "./shows.js";
import { seedCommunity } from "./community.js";
import { seedOrders } from "./orders.js";
import { SEED_STUDIOS, type SeedStudio } from "./studios.js";

type CatalogWork = {
  key: string;
  note?: { text: string; source: string; license: string };
  title: string;
  artist: string;
  date: string;
  medium: string;
  dimensions: string;
  holder: string;
  sourceUrl: string;
  license: string;
  category: string;
  image: string;
  thumb: string;
  zoom?: string;
  width: number;
  height: number;
  tags: string[];
  origin?: string;
};

const catalog: CatalogWork[] = JSON.parse(readFileSync(new URL("./catalog.json", import.meta.url), "utf8"));
// main colours of each library image, read once from the files (see palettes.json)
const palettes: Record<string, Swatch[]> = JSON.parse(readFileSync(new URL("./palettes.json", import.meta.url), "utf8"));
const DAY = 24 * 60 * 60 * 1000;

function hash(value: string) {
  return createHash("md5").update(value).digest("hex");
}

function stableId(value: string) {
  return new ObjectId(hash(value).slice(0, 24));
}

function pick(value: string, salt: string, modulo: number) {
  return parseInt(hash(`${salt}:${value}`).slice(0, 8), 16) % modulo;
}

function printSize(work: CatalogWork) {
  const long = [50, 60, 70][pick(work.key, "size", 3)];
  const ratio = Math.min(work.width, work.height) / Math.max(work.width, work.height);
  const short = Math.round(long * ratio);
  return work.width >= work.height ? { widthCm: long, heightCm: short } : { widthCm: short, heightCm: long };
}

function priceFor(work: CatalogWork, framed: boolean, longSide: number) {
  const base = longSide >= 70 ? 6800 : longSide >= 60 ? 5200 : 3800;
  return base + (framed ? 1800 : 0) + pick(work.key, "price", 6) * 250;
}

// "Late 16th century" reads "late 16th century" mid-sentence, but a name such as "Safavid dynasty" keeps its capital
function lowerFirst(value: string) {
  return /^(late|early|mid|about|circa|ca\.|probably|possibly|before|after|dated|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b/i.test(value)
    ? value.charAt(0).toLowerCase() + value.slice(1)
    : value;
}

function describe(work: CatalogWork, framed: boolean, editionSize: number, size: { widthCm: number; heightCm: number }) {
  const maker = work.artist.startsWith("Unknown") ? "an unknown artist" : work.artist;
  const medium = work.medium ? `${work.medium.charAt(0).toUpperCase()}${work.medium.slice(1)}` : "A work";
  const date = work.date ? `, ${lowerFirst(work.date)}` : "";
  const origin = work.origin ? `, ${work.origin.split(" (")[0]}` : "";
  const finish = framed
    ? "Framed in natural wood with a museum mat and glazing, ready to hang."
    : "Unframed, shipped flat between boards so you can frame it your way.";
  return [
    `${medium}${date}, by ${maker}${origin}.`,
    `This archival giclée print is made with pigment inks on 310 gsm cotton rag paper, ${size.widthCm} × ${size.heightCm} cm, in a numbered edition of ${editionSize}. Each print is signed and numbered in pencil.`,
    finish,
    `The original is held by the ${work.holder.replace(/^the\s+/i, "")}.`,
  ].join(" ");
}

async function seed() {
  const db = await connectDB();
  const now = Date.now();
  const users = db.collection<UserDoc>("user");
  const categories = db.collection<CategoryDoc>("categories");
  const listings = db.collection<ListingDoc>("listings");

  const studioDocs = new Map<string, { studio: SeedStudio; id: ObjectId; image: string | null }>();
  const personalShops: { studioId: ObjectId; ownerId: ObjectId; category: string; works: number }[] = [];
  for (const studio of SEED_STUDIOS) {
    const stableStudioId = stableId(`studio:${studio.key}`);
    const firstWork = catalog.find((work) => studio.categories.includes(work.category));
    const image = firstWork?.thumb ?? null;
    const created = { $setOnInsert: { createdAt: new Date(now - 120 * DAY), emailVerified: false, followerCount: 0, followingCount: 0 } };

    if (!studio.businessName) {
      const email = studio.ownerEmail ?? `${studio.key}.artist@sample.khayal.art`;
      const personId = (await users.findOne({ email }, { projection: { _id: 1 } }))?._id ?? stableStudioId;
      await users.updateOne(
        { _id: personId },
        {
          $set: {
            kind: "person" as const,
            name: studio.ownerName ?? studio.name,
            email,
            image,
            role: "seller" as const,
            sellerStatus: "approved" as const,
            businessDescription: null,
            artistVerified: true,
            makesArt: true,
            profileCover: firstWork?.image ?? null,
            bio: studio.ownerBio ?? studio.bio,
            city: studio.city,
            isBanned: false,
            seed: true,
            updatedAt: new Date(now),
          },
          $unset: { businessName: "", ownerId: "", members: "", roles: "" },
          ...created,
        },
        { upsert: true },
      );
      studioDocs.set(studio.key, { studio, id: personId, image });
      continue;
    }

    const demoOwner = studio.ownerEmail ? await users.findOne({ email: studio.ownerEmail }) : null;
    const ownerId = demoOwner?._id ?? stableId(`owner:${studio.key}`);
    const ownerFields = {
      kind: "person" as const,
      role: studio.ownerSells ? ("seller" as const) : ("user" as const),
      sellerStatus: studio.ownerSells ? ("approved" as const) : null,
      businessDescription: studio.ownerSells?.statement ?? null,
      artistVerified: true,
      makesArt: true,
      bio: studio.ownerBio ?? null,
      city: studio.city,
      isBanned: false,
      updatedAt: new Date(now),
    };
    if (demoOwner) {
      // the owner's own picture is left blank (initials), so it never looks like the studio's logo when switching between them
      await users.updateOne({ _id: ownerId }, { $set: { ...ownerFields, image: null }, $unset: { businessName: "", coverImage: "" } });
    } else {
      await users.updateOne(
        { _id: ownerId },
        { $set: { ...ownerFields, name: studio.ownerName ?? studio.name, email: `${studio.key}.owner@sample.khayal.art`, image: null, seed: true }, $unset: { businessName: "" }, ...created },
        { upsert: true },
      );
    }
    const roles = [
      { _id: stableId(`role:${studio.key}:manager`), name: "Manager", permissions: ["works", "orders", "messages", "posts", "shows", "team", "settings"] as StudioPermission[], showOnPage: true },
      { _id: stableId(`role:${studio.key}:artist`), name: "Artist", permissions: ["posts", "messages"] as StudioPermission[], showOnPage: true },
      ...(studio.roles ?? []).map((role) => ({ _id: stableId(`role:${studio.key}:${role.key}`), name: role.name, permissions: role.permissions as StudioPermission[], showOnPage: role.showOnPage })),
    ];
    if (studio.ownerSells) personalShops.push({ studioId: stableStudioId, ownerId, ...studio.ownerSells });
    const members = [{ userId: ownerId, roleId: null as ObjectId | null, joinedAt: new Date(now - 120 * DAY) }];
    await users.updateOne(
      { _id: stableStudioId },
      {
        $set: {
          kind: "studio" as const,
          ownerId,
          members,
          roles,
          name: studio.businessName,
          email: `${studio.key}.studio@sample.khayal.art`,
          image,
          coverImage: firstWork?.image ?? null,
          role: "seller" as const,
          sellerStatus: "approved" as const,
          businessName: studio.businessName,
          businessDescription: studio.bio,
          artistVerified: true,
          makesArt: true,
          bio: null,
          city: studio.city,
          isBanned: false,
          seed: true,
          updatedAt: new Date(now),
        },
        ...created,
      },
      { upsert: true },
    );
    studioDocs.set(studio.key, { studio, id: stableStudioId, image });
  }

  const categoryIds = new Map<string, ObjectId>();
  for (const category of SEED_CATEGORIES) {
    const cover = catalog.find((work) => work.category === category.slug);
    const existing = await categories.findOne({ slug: category.slug });
    const id = existing?._id ?? stableId(`category:${category.slug}`);
    await categories.updateOne(
      { _id: id },
      {
        $set: { name: category.name, slug: category.slug, description: category.description, image: cover?.thumb ?? "", isActive: true, seed: true, updatedAt: new Date(now) },
        $setOnInsert: { createdAt: new Date(now - 150 * DAY) },
      },
      { upsert: true },
    );
    categoryIds.set(category.slug, id);
  }

  const keep: ObjectId[] = [];
  let pending = 0;
  const realSales = new Map(
    (
      await db
        .collection("orders")
        .aggregate<{ _id: ObjectId; n: number }>([{ $match: { seed: { $ne: true }, status: { $in: ["confirmed", "shipped", "delivered"] } } }, { $group: { _id: "$listingId", n: { $sum: 1 } } }])
        .toArray()
    ).map((row) => [String(row._id), row.n]),
  );
  for (const work of catalog) {
    const owner = [...studioDocs.values()].find(({ studio }) => studio.categories.includes(work.category)) ?? [...studioDocs.values()][0];
    const category = SEED_CATEGORIES.find((item) => item.slug === work.category)!;
    const framed = pick(work.key, "framed", 5) < 3;
    const size = printSize(work);
    const longSide = Math.max(size.widthCm, size.heightCm);
    const editionSize = [10, 15, 20, 25, 25, 30, 50][pick(work.key, "edition-size", 7)];
    const fullyCollected = pick(work.key, "collected", 30) === 0;
    const collectedBefore = fullyCollected ? editionSize : pick(work.key, "presold", editionSize - 1);
    const isPending = pending < 6 && pick(work.key, "pending", 25) === 0;
    if (isPending) pending++;
    const id = stableId(`listing:${work.key}`);
    keep.push(id);
    const stock = Math.max(0, editionSize - collectedBefore - (realSales.get(String(id)) ?? 0));
    const createdAt = new Date(now - (pick(work.key, "age", 75) + 1) * DAY - pick(work.key, "hour", 20) * 3600 * 1000);

    await listings.updateOne(
      { _id: id },
      {
        $set: {
          // dates are written fresh on every seed, so a reseed always gives a recent, consistent catalogue
          createdAt,
          title: work.title,
          description: describe(work, framed, editionSize, size),
          images: [{ url: work.image, thumb: work.thumb, ...(work.zoom ? { zoom: work.zoom } : {}), width: work.width, height: work.height, alt: `${work.title} by ${work.artist}` }],
          palette: palettes[work.key] ?? null,
          colours: coloursOf(palettes[work.key]),
          price: priceFor(work, framed, longSide),
          categoryId: categoryIds.get(work.category)!,
          category: { name: category.name, slug: category.slug },
          condition: "new",
          location: owner.studio.city,
          sellerId: owner.id,
          seller: { id: owner.id, name: owner.studio.businessName ?? owner.studio.ownerName ?? owner.studio.name, image: owner.image, businessName: owner.studio.businessName, city: owner.studio.city },
          status: isPending ? "pending" : stock === 0 ? "sold" : "approved",
          isFeatured: !isPending && stock > 0 && pick(work.key, "featured", 12) === 0,
          // featured some day in the last week, so the one-week setting has sample works to show
          featuredAt: new Date(now - pick(work.key, "featured-day", 6) * DAY),
          kind: "print",
          medium: "Archival giclée print on cotton rag paper",
          widthCm: size.widthCm,
          heightCm: size.heightCm,
          depthCm: framed ? 3 : null,
          year: new Date(now).getFullYear(),
          framed,
          editionSize,
          stock: isPending ? editionSize : stock,
          original: { artist: work.artist, title: work.title, date: work.date ?? "", medium: work.medium ?? "", holder: work.holder, sourceUrl: work.sourceUrl, license: work.license, note: work.note ?? null },
          deliveryFee: framed ? 180 : 120,
          rejectionReason: null,
          approvedAt: isPending ? null : createdAt,
          seed: true,
          updatedAt: createdAt,
        },
        $setOnInsert: { views: isPending ? 0 : 20 + pick(work.key, "views", 600), holds: [] },
        $unset: { edition: "", hold: "" },
      },
      { upsert: true },
    );
  }

  const removed = await listings.deleteMany({ seed: true, _id: { $nin: keep } });
  for (const shop of personalShops) {
    const owner = await users.findOne({ _id: shop.ownerId }, { projection: { name: 1, image: 1, city: 1 } });
    const works = await listings.find({ sellerId: shop.studioId, "category.slug": shop.category, status: "approved" }, { projection: { _id: 1 } }).sort({ _id: 1 }).limit(shop.works).toArray();
    if (!owner || !works.length) continue;
    await listings.updateMany(
      { _id: { $in: works.map((work) => work._id) } },
      { $set: { sellerId: owner._id, seller: { id: owner._id, name: owner.name, image: owner.image ?? null, businessName: null, city: owner.city ?? null, suspended: false } } },
    );
  }
  // Saved works for the demo accounts, chosen by each one's taste and never their own
  const demoTaste: [string, [string, number][]][] = [
    ["demo.user@khayal.art", [["botanical", 3], ["calligraphy", 2], ["landscapes", 2], ["textile-art", 1]]],
    ["demo.nadia@khayal.art", [["watercolour", 2], ["birds-and-animals", 2], ["rivers-and-boats", 2], ["botanical", 1]]],
    ["demo.artist@khayal.art", [["textile-art", 2], ["pattern-and-tiles", 2], ["drawing-and-sketch", 1]]],
  ];
  for (const [email, taste] of demoTaste) {
    const person = await users.findOne({ email });
    if (!person) continue;
    const picks: { _id: ObjectId }[] = [];
    for (const [slug, count] of taste) {
      picks.push(...(await listings.find({ seed: true, status: "approved", "category.slug": slug, sellerId: { $ne: person._id } }, { projection: { _id: 1 } }).sort({ views: -1 }).limit(count).toArray()));
    }
    await users.updateOne({ _id: person._id }, { $set: { wishlist: [...new Set(picks.map((pick) => String(pick._id)))].map((id) => new ObjectId(id)) } });
  }

  const orderCount = await seedOrders(db, new Map([...studioDocs].map(([key, value]) => [key, value.id])), now);
  console.log(`Seeded ${orderCount} sample orders with payments and reviews.`);
  const proofs = catalog.filter((work) => work.category === "drawing-and-sketch").map((work) => work.thumb);
  const inbox = await seedInbox(db, proofs, now);
  console.log(`Seeded ${inbox.applications} sample artist applications and ${inbox.messages} contact messages.`);
  const community = await seedCommunity(db, new Map([...studioDocs].map(([key, value]) => [key, value.id])), now);
  console.log(`Seeded ${community.posts} posts, ${community.comments} comments, ${community.appreciations} appreciations and ${community.follows} follows.`);
  const extra = await seedArtists(db, now);
  console.log(`Seeded ${extra.artists} more artists, ${extra.posts} artist posts, ${extra.comments} comments and ${extra.follows} more follows.`);
  for (const studio of SEED_STUDIOS.filter((item) => item.team?.length)) {
    for (const member of studio.team!) {
      const person = await users.findOne({ email: member.email }, { projection: { _id: 1 } });
      if (!person) continue;
      await users.updateOne(
        { _id: stableId(`studio:${studio.key}`), "members.userId": { $ne: person._id } },
        { $push: { members: { userId: person._id, roleId: stableId(`role:${studio.key}:${member.role}`), joinedAt: new Date(now - member.days * DAY) } } },
      );
    }
  }
  // Merian's Poivre d'inde plate opens the home page until the team chooses another work
  const weekly = stableId("listing:cma-132861");
  const week = await db.collection<{ _id: string }>("meta").updateOne({ _id: "work-of-the-week" }, { $setOnInsert: { listingId: weekly, at: new Date(now) } }, { upsert: true });
  if (week.upsertedCount) await listings.updateOne({ _id: weekly }, { $set: { isFeatured: true } });
  if (week.upsertedCount) console.log("Set the work of the week.");
  // a week at the top of the home page draws more visits than any other featured work, so the sample numbers say so too
  const pickId = (await db.collection<{ _id: string; listingId: ObjectId }>("meta").findOne({ _id: "work-of-the-week" }))?.listingId;
  if (pickId) {
    const [top] = await listings.find({ isFeatured: true, _id: { $ne: pickId } }, { projection: { views: 1 } }).sort({ views: -1 }).limit(1).toArray();
    if (top) await listings.updateOne({ _id: pickId, seed: true }, { $max: { views: Math.round((top.views ?? 0) * 1.3) } });
  }
  console.log(`Seeded ${await seedWeekViews(db, now)} days of sample views for Trending now.`);
  console.log(`Seeded ${await seedShows(db, now)} shows.`);
  console.log(`Seeded ${await seedCustomPieces(db, now)} sample custom pieces.`);
  console.log(`Seeded ${await seedCollections(db, now)} sample collections.`);
  console.log(`Seeded ${await seedMessages(db, now)} sample conversations.`);
  console.log(`Seeded the demo artist's extras: ${await seedDemoExtras(db)} credited prints.`);
  console.log(`Moved ${await alignJoinDates(db)} join dates to before each account's first activity.`);
  console.log(`Saved ${await takeDemoSnapshot()} demo items to restore every night.`);
  // seeding brings sample accounts back; a live site keeps them hidden
  if ((await siteMode()) === "live") console.log(`Live mode: ${(await applySiteMode("live")).accounts} sample accounts hidden again.`);

  // the sample dates were just written from today, so the nightly shift starts counting from now
  await db.collection<{ _id: string; at: Date }>("meta").updateOne({ _id: "sample-clock" }, { $set: { at: new Date(now) } }, { upsert: true });
  console.log(`Seeded ${SEED_STUDIOS.length} studios, ${SEED_CATEGORIES.length} categories, ${catalog.length} listings (${pending} pending review). Removed ${removed.deletedCount} old sample listings.`);
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => closeDB());
