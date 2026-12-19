import { createRemoteJWKSet, jwtVerify } from "jose";
import { clientUrl } from "../config/env.js";
import { getDB } from "../config/db.js";
import { toObjectId } from "./objectId.js";
import { type AuthUser, ROLES, type Role, SELLER_STATUSES, type SellerStatus, type UserDoc } from "../types/index.js";

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  jwks ??= createRemoteJWKSet(new URL("/api/auth/jwks", clientUrl()));
  return jwks;
}

export class AuthError extends Error {
  constructor(
    public status: 401 | 403,
    message: string,
  ) {
    super(message);
  }
}

export async function userFromToken(token: string | undefined | null): Promise<AuthUser> {
  if (!token) throw new AuthError(401, "Please log in to continue");

  let userId: string;
  try {
    const issuer = clientUrl();
    const { payload } = await jwtVerify(token, getJwks(), { issuer, audience: issuer });
    if (typeof payload.sub !== "string") throw new Error("Token has no subject");
    userId = payload.sub;
  } catch {
    throw new AuthError(401, "Your session has expired, please log in again");
  }

  const id = toObjectId(userId);
  const user = id ? await getDB().collection<UserDoc>("user").findOne({ _id: id }) : null;
  if (!user || user.kind === "studio") throw new AuthError(401, "Your account was not found, please log in again");
  if (user.isBanned) throw new AuthError(403, "Your account has been suspended. Contact support for help");

  return {
    id: userId,
    name: user.name,
    email: user.email,
    image: user.image ?? null,
    role: ROLES.includes(user.role as Role) ? (user.role as Role) : "user",
    sellerStatus: SELLER_STATUSES.includes(user.sellerStatus as SellerStatus) ? (user.sellerStatus as SellerStatus) : null,
    createdAt: user.createdAt,
  };
}
