import { createHash } from "node:crypto";
import { type Db, ObjectId } from "mongodb";
import type { ListingDoc, ShowDoc } from "../types/index.js";

const DAY = 24 * 60 * 60 * 1000;
const stableId = (value: string) => new ObjectId(createHash("sha256").update(value).digest("hex").slice(0, 24));

const SHOWS = [
  {
    key: "rivers",
    slug: "where-rivers-run",
    title: "Where Rivers Run",
    subtitle: "Boats, banks and the light on moving water",
    curator: "Khayal",
    categories: ["rivers-and-boats"],
    count: 10,
    opensIn: -6,
    runs: 30,
    statement:
      "Anyone who grew up in Bengal knows a river by heart, and painters everywhere keep returning to theirs. This room gathers river scenes from many countries and centuries: working boats, quiet banks, mist and weather moving in. Each work here is a numbered print after a museum original, credited to the artist who painted it and the museum that keeps it. Walk through slowly, the way you would along a ghat at evening.",
  },
  {
    key: "page",
    slug: "the-quiet-page",
    title: "The Quiet Page",
    subtitle: "Calligraphy and drawing, the art of the line",
    curator: "Rong Atelier",
    curatorKey: "rong",
    categories: ["calligraphy", "drawing-and-sketch"],
    count: 10,
    opensIn: 5,
    runs: 40,
    venue: { name: "Rong Atelier print room", address: "Near Shaheb Bazar", city: "Rajshahi", mapUrl: "https://www.openstreetmap.org/search?query=Shaheb%20Bazar%2C%20Rajshahi" },
    reception: { inDays: 5, hour: 17, note: "Tea, and the printers at work on the press" },
    statement:
      "Before colour there was the line. This show brings together calligraphy and drawings where a single stroke carries everything: weight, speed, hesitation. Some pages are centuries old, some are studies an artist never meant to show. All are prints after museum originals, chosen by the team at Rong Atelier in Rajshahi.",
  },
  {
    key: "night",
    slug: "after-dark",
    title: "After Dark",
    subtitle: "Moonlight, lamps and the hours after sunset",
    curator: "Khayal",
    categories: ["night-and-moonlight"],
    count: 8,
    opensIn: -60,
    runs: 40,
    statement:
      "Night asks painters to work with almost nothing: a moon, a lamp, a reflection. This past show collected works where darkness does most of the talking. The prints remain available from their studios.",
  },
];

// A Dhaka-time hour on the day the show opens (Bangladesh is UTC+6).
function receptionTime(now: number, inDays: number, hour: number) {
  const day = new Date(now + inDays * DAY);
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour - 6));
}

export async function seedShows(db: Db, now: number) {
  const shows = db.collection<ShowDoc>("shows");
  const listings = db.collection<ListingDoc>("listings");
  await shows.deleteMany({ seed: true });
  let made = 0;
  for (const plan of SHOWS) {
    const works = await listings
      .find({ seed: true, status: { $in: ["approved", "sold"] }, "category.slug": { $in: plan.categories } }, { projection: { _id: 1, images: 1 } })
      .sort({ views: -1 })
      .limit(plan.count)
      .toArray();
    if (works.length < 2) continue;
    const opensAt = new Date(now + plan.opensIn * DAY);
    await shows.insertOne({
      _id: stableId(`show:${plan.key}`),
      slug: plan.slug,
      title: plan.title,
      subtitle: plan.subtitle,
      statement: plan.statement,
      curator: plan.curator,
      cover: { url: works[0].images[0].url, thumb: works[0].images[0].thumb },
      workIds: works.map((work) => work._id),
      opensAt,
      closesAt: new Date(opensAt.getTime() + plan.runs * DAY),
      published: true,
      status: "published",
      reviewNote: null,
      curatorId: "curatorKey" in plan && plan.curatorKey ? ((await db.collection("user").findOne({ email: `${plan.curatorKey}.studio@sample.khayal.art` }, { projection: { _id: 1 } }))?._id ?? null) : null,
      format: "venue" in plan && plan.venue ? "in-person" : "online",
      venue: "venue" in plan && plan.venue ? plan.venue : null,
      receptionAt: "reception" in plan && plan.reception ? receptionTime(now, plan.reception.inDays, plan.reception.hour) : null,
      receptionNote: "reception" in plan && plan.reception ? plan.reception.note : "",
      remindersSentAt: plan.opensIn <= 0 ? opensAt : null,
      seed: true,
      createdAt: new Date(opensAt.getTime() - 10 * DAY),
      updatedAt: new Date(opensAt.getTime() - 10 * DAY),
    });
    made++;
  }
  return made;
}
