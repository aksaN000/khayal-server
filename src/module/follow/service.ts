import { ObjectId } from "mongodb";
import type { UserDoc } from "../../types/index.js";
import { hasShop, isVerifiedArtist, makesArt } from "../../utils/artist.js";
import { blockSet, visibleCity } from "../../utils/privacy.js";
import { studioModel } from "../studio/model.js";
import { followModel } from "./model.js";

export type Suggestion = {
  _id: string;
  name: string;
  image: string | null;
  businessName: string | null;
  city: string | null;
  works: number;
  verified: boolean;
  reason: string;
};

type Candidate = { score: number; reasons: { weight: number; text: string }[] };

const displayName = (user: Pick<UserDoc, "name" | "businessName" | "role" | "sellerStatus">) => (hasShop(user) && user.businessName ? user.businessName : user.name);

function tasteVector(rows: { embedding?: number[]; weight: number }[]) {
  const usable = rows.filter((row) => Array.isArray(row.embedding) && row.embedding.length > 0);
  if (usable.length === 0) return null;
  const size = usable[0].embedding!.length;
  const sum = new Array<number>(size).fill(0);
  for (const row of usable) for (let i = 0; i < size; i++) sum[i] += row.embedding![i] * row.weight;
  const length = Math.hypot(...sum) || 1;
  return sum.map((value) => value / length);
}

async function popular(viewer: ObjectId | null, exclude: ObjectId[], limit: number): Promise<Suggestion[]> {
  const rows = (await followModel.suggestions(viewer, exclude, limit)) as (UserDoc & { works: number; verified: boolean; hasShop: boolean })[];
  return rows.map((row) => ({
    _id: String(row._id),
    name: row.name,
    image: row.image ?? null,
    businessName: row.businessName ?? null,
    city: row.city ?? null,
    works: row.works ?? 0,
    verified: Boolean(row.verified),
    reason: (row.followerCount ?? 0) >= 5 ? "Popular on Khayal" : row.hasShop ? "Verified studio" : row.verified ? "Verified artist" : "New on Khayal",
  }));
}

export type TasteProfile = { people: Map<string, Candidate>; kinds: Map<string, number> };

export async function tasteProfile(viewer: ObjectId, following: ObjectId[]): Promise<TasteProfile> {
  const people = new Map<string, Candidate>();
  const add = (id: ObjectId | string, weight: number, text: string) => {
    const key = String(id);
    const entry = people.get(key) ?? { score: 0, reasons: [] };
    entry.score += weight;
    entry.reasons.push({ weight, text });
    people.set(key, entry);
  };

  const signals = await followModel.tasteSignals(viewer);
  const weightOf = new Map<string, number>();
  for (const work of signals.works) weightOf.set(String(work.id), (weightOf.get(String(work.id)) ?? 0) + work.weight);
  const liked = await followModel.embeddingsFor([...weightOf.keys()].map((key) => new ObjectId(key)));
  const categories = new Map<string, number>();
  for (const work of liked) {
    const name = (work.category as { name?: string } | undefined)?.name;
    if (name) categories.set(name, (categories.get(name) ?? 0) + (weightOf.get(String(work._id)) ?? 1));
  }
  const loved = [...categories.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const vector = tasteVector(liked.map((work) => ({ embedding: work.embedding as number[] | undefined, weight: weightOf.get(String(work._id)) ?? 1 })));

  const [similar, social] = await Promise.all([vector ? followModel.similarSellers(vector, 60) : Promise.resolve([]), followModel.followedByFollows(following)]);

  const best = Math.max(0, ...similar.map((row) => row.score));
  for (const row of similar) {
    const shared = loved.find((name) => row.categories.includes(name));
    const text = shared ? `Because you like ${shared.toLowerCase()}` : "Similar in feel to works you liked";
    add(row._id, 4 * (row.score / (best || 1)), text);
  }

  const touched = new Map<string, number>();
  for (const id of signals.touchedPeople) touched.set(String(id), (touched.get(String(id)) ?? 0) + 1);
  for (const [id, n] of touched) add(id, 2 * Math.min(n, 3), "You appreciated their work");

  const viaIds = [...new Set(social.flatMap((row) => row.via.map(String)))];
  const viaNames = new Map((await followModel.namesOf(viaIds.map((id) => new ObjectId(id)))).map((user) => [String(user._id), displayName(user)]));
  for (const row of social) {
    const first = viaNames.get(String(row.via[0])) ?? "people you follow";
    add(row._id, 1.5 * Math.min(row.n, 4), row.n > 1 ? `Followed by ${first} and ${row.n - 1} other${row.n === 2 ? "" : "s"} you follow` : `Followed by ${first}`);
  }

  const kinds = new Map<string, number>();
  for (const kind of signals.kinds) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  return { people, kinds };
}

export const topReason = (entry: Candidate) => [...entry.reasons].sort((a, b) => b.weight - a.weight)[0].text;

export async function suggestFor(viewer: ObjectId | null, limit: number): Promise<Suggestion[]> {
  if (!viewer) return popular(null, [], limit);
  const [following, blocks, me, studios] = await Promise.all([followModel.followingIds(viewer), blockSet(viewer), followModel.preferences(viewer), studioModel.studiosOf(viewer)]);
  // the studios someone works in are their own, not suggestions
  const exclude = [viewer, ...following, ...blocks, ...studios.map((studio) => studio._id)];
  const skip = new Set(exclude.map(String));
  if (me?.personalize === false) return popular(viewer, exclude, limit);

  const { people } = await tasteProfile(viewer, following);
  const candidates = new Map([...people].filter(([key]) => !skip.has(key)));

  const ids = [...candidates.keys()];
  const cards = ids.length ? await followModel.candidateCards(ids.map((key) => new ObjectId(key))) : [];
  const works = await followModel.approvedWorksBySeller(cards.map((card) => card._id));
  const ranked = cards
    .filter((card) => makesArt(card))
    .map((card) => {
      const entry = candidates.get(String(card._id))!;
      const verified = isVerifiedArtist(card);
      const score = entry.score + (verified ? 0.5 : 0) + Math.log10(1 + (card.followerCount ?? 0)) * 0.3;
      const reason = topReason(entry);
      return {
        score,
        suggestion: {
          _id: String(card._id),
          name: card.name,
          image: card.image ?? null,
          businessName: hasShop(card) ? (card.businessName ?? null) : null,
          city: visibleCity(card),
          works: works.get(String(card._id)) ?? 0,
          verified,
          reason,
        },
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((row) => row.suggestion);

  if (ranked.length >= limit) return ranked;
  const taken = [...exclude, ...cards.map((card) => card._id)];
  return [...ranked, ...(await popular(viewer, taken, limit - ranked.length))];
}
