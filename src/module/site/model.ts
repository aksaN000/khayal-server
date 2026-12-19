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
