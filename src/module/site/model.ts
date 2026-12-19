import { getDB } from "../../config/db.js";

export type SiteMode = "demo" | "live";

const meta = () => getDB().collection<{ _id: string; mode: SiteMode; at: Date }>("meta");
const KEY = "site-mode";
// read on most requests, so kept briefly in memory; a switch shows up within half a minute everywhere
const TTL = 30_000;
let cached: { mode: SiteMode; until: number } | null = null;

export async function siteMode(fresh = false): Promise<SiteMode> {
  if (!fresh && cached && cached.until > Date.now()) return cached.mode;
  const doc = await meta().findOne({ _id: KEY });
  const mode = doc?.mode ?? "demo";
  cached = { mode, until: Date.now() + TTL };
  return mode;
}

export async function saveSiteMode(mode: SiteMode) {
  await meta().updateOne({ _id: KEY }, { $set: { mode, at: new Date() } }, { upsert: true });
  cached = { mode, until: Date.now() + TTL };
}

export const isLive = async () => (await siteMode()) === "live";

// In Live mode admin lists and numbers count only real records; sample ones stay in the database for Demo.
export async function realOnly(): Promise<Record<string, unknown>> {
  return (await isLive()) ? { seed: { $ne: true }, sampleHidden: { $ne: true }, sampleRecord: { $ne: true } } : {};
}

// How long a work stays featured on the home page: until the team removes it, or for one week from the day it was featured.
export type FeaturedFor = "always" | "week";
export const FEATURE_DAYS = 7;
const FEATURED_KEY = "featured-for";
let featuredCached: { value: FeaturedFor; until: number } | null = null;

export async function featuredFor(fresh = false): Promise<FeaturedFor> {
  if (!fresh && featuredCached && featuredCached.until > Date.now()) return featuredCached.value;
  const doc = await getDB().collection<{ _id: string; value: FeaturedFor }>("meta").findOne({ _id: FEATURED_KEY });
  const value = doc?.value ?? "always";
  featuredCached = { value, until: Date.now() + TTL };
  return value;
}

export async function saveFeaturedFor(value: FeaturedFor) {
  await getDB().collection<{ _id: string; value: FeaturedFor; at: Date }>("meta").updateOne({ _id: FEATURED_KEY }, { $set: { value, at: new Date() } }, { upsert: true });
  featuredCached = { value, until: Date.now() + TTL };
}

// whether one work is featured right now, by the same rule as the filter below
export async function featuredNowOf() {
  const week = (await featuredFor()) === "week";
  const since = Date.now() - FEATURE_DAYS * 24 * 60 * 60 * 1000;
  return (work: { isFeatured?: boolean; featuredAt?: Date | null }) => Boolean(work.isFeatured && (!week || (work.featuredAt && work.featuredAt.getTime() >= since)));
}

// what "featured" means right now, for every query that lists featured works
export async function featuredFilter() {
  return (await featuredFor()) === "week" ? { isFeatured: true, featuredAt: { $gte: new Date(Date.now() - FEATURE_DAYS * 24 * 60 * 60 * 1000) } } : { isFeatured: true };
}
