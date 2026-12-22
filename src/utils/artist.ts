import type { UserDoc } from "../types/index.js";

type ArtistFields = Pick<UserDoc, "role" | "sellerStatus" | "artistVerified" | "makesArt">;

export const hasShop = (user: Pick<UserDoc, "role" | "sellerStatus">) => user.role === "seller" && user.sellerStatus === "approved";

export const hasStudio = (user: Pick<UserDoc, "role" | "sellerStatus" | "businessName">) => hasShop(user) && Boolean(user.businessName);

export const isVerifiedArtist = (user: ArtistFields) => Boolean(user.artistVerified) || hasShop(user);

export const makesArt = (user: ArtistFields) => isVerifiedArtist(user) || user.role === "seller" || Boolean(user.sellerStatus) || Boolean(user.makesArt);

// whether a seller is a studio or an artist selling under their own name, for wording (the site has the same helper)
export const sellerKind = (seller: { businessName?: string | null }) => (seller.businessName ? "studio" : "artist");

export const CARD_FIELDS = { kind: 1, name: 1, image: 1, city: 1, showCity: 1, bio: 1, businessDescription: 1, role: 1, sellerStatus: 1, businessName: 1, makesArt: 1, artistVerified: 1, followerCount: 1, createdAt: 1 } as const;

export function personCard(user: UserDoc & { works?: number }, following?: Set<string>) {
  const shop = hasShop(user);
  return {
    _id: String(user._id),
    // a studio's page is its shop page, so lists link it there rather than to a person's profile
    studio: user.kind === "studio",
    name: user.name,
    image: user.image ?? null,
    city: user.showCity === false ? null : (user.city ?? null),
    // a studio writes about itself in its shop description, so its card uses that when it has no bio
    bio: (user.bio || (user.kind === "studio" ? user.businessDescription : null))?.slice(0, 160) || null,
    businessName: shop ? (user.businessName ?? null) : null,
    isArtist: isVerifiedArtist(user),
    makesArt: makesArt(user),
    hasShop: shop,
    isStudio: user.kind === "studio",
    followerCount: user.followerCount ?? 0,
    works: user.works ?? 0,
    following: following ? following.has(String(user._id)) : false,
  };
}
