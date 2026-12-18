import type { UserDoc } from "../types/index.js";

type ArtistFields = Pick<UserDoc, "role" | "sellerStatus" | "artistVerified" | "makesArt">;

export const hasShop = (user: Pick<UserDoc, "role" | "sellerStatus">) => user.role === "seller" && user.sellerStatus === "approved";

export const isVerifiedArtist = (user: ArtistFields) => Boolean(user.artistVerified) || hasShop(user);

export const makesArt = (user: ArtistFields) => isVerifiedArtist(user) || user.role === "seller" || Boolean(user.sellerStatus) || Boolean(user.makesArt);
