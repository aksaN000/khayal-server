import type { ObjectId } from "mongodb";
import type { PostDoc } from "../../types/index.js";
import { followModel } from "../follow/model.js";
import { tasteProfile, topReason } from "../follow/service.js";
import { type PostFilter, postModel } from "./model.js";

const POOL = 200;
const KIND_PHRASE: Record<string, string> = {
  process: "process posts",
  sketch: "sketches",
  finished: "finished works",
  visit: "exhibition visits",
  thought: "thoughts from artists",
};

const kindKey = (post: Pick<PostDoc, "kind" | "customKind">) => (post.kind === "other" && post.customKind ? `other:${post.customKind}` : post.kind);
const kindPhrase = (key: string) => (key.startsWith("other:") ? `${key.slice(6).toLowerCase()} posts` : (KIND_PHRASE[key] ?? null));

export type Ranked = { post: PostDoc; reason: string | null };

export async function personalDiscover(viewer: ObjectId, page: number, limit: number, filter: PostFilter): Promise<{ rows: Ranked[]; hasMore: boolean } | null> {
  const me = await followModel.preferences(viewer);
  if (me?.personalize === false) return null;
  const following = await followModel.followingIds(viewer);
  const [pool, profile] = await Promise.all([postModel.popular(0, POOL, filter, true), tasteProfile(viewer, following)]);
  if (pool.length === 0) return { rows: [], hasMore: false };
  if (profile.people.size === 0 && profile.kinds.size === 0) return null;

  const followed = new Set(following.map(String));
  const seen = await postModel.appreciatedBy(viewer, "post", pool.map((post) => post._id));
  const topPerson = Math.max(1, ...[...profile.people.values()].map((entry) => entry.score));
  const topKind = Math.max(1, ...profile.kinds.values());

  const scored = pool.map((post) => {
    const author = String(post.authorId);
    const entry = profile.people.get(author);
    const kind = kindKey(post);
    const kindWeight = profile.kinds.get(kind) ?? 0;
    const lift = 1 + 1.2 * ((entry?.score ?? 0) / topPerson) + 0.6 * (kindWeight / topKind) + (followed.has(author) ? 0.3 : 0);
    const damp = (post.authorId.equals(viewer) ? 0.3 : 1) * (seen.has(String(post._id)) ? 0.7 : 1);
    const phrase = kindWeight > 0 ? kindPhrase(kind) : null;
    const reason = followed.has(author) || post.authorId.equals(viewer) ? null : entry ? topReason(entry) : phrase ? `Because you enjoy ${phrase}` : null;
    return { post, author, score: (post.score ?? 0) * lift * damp, reason };
  });

  const ordered: typeof scored = [];
  const perAuthor = new Map<string, number>();
  const left = [...scored];
  while (left.length) {
    let best = 0;
    let bestValue = -1;
    left.forEach((item, index) => {
      const value = item.score * 0.55 ** (perAuthor.get(item.author) ?? 0);
      if (value > bestValue) {
        bestValue = value;
        best = index;
      }
    });
    const [item] = left.splice(best, 1);
    perAuthor.set(item.author, (perAuthor.get(item.author) ?? 0) + 1);
    ordered.push(item);
  }

  const start = (page - 1) * limit;
  const rows = ordered.slice(start, start + limit).map(({ post, reason }) => {
    const { score: _score, ...clean } = post;
    return { post: clean as PostDoc, reason };
  });
  return { rows, hasMore: ordered.length > start + limit };
}
