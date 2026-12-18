import type { ObjectId } from "mongodb";

export const ROLES = ["user", "seller", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const SELLER_STATUSES = ["pending", "approved", "rejected"] as const;
export type SellerStatus = (typeof SELLER_STATUSES)[number];

export const CONDITIONS = ["new", "like-new", "used", "refurbished"] as const;
export type Condition = (typeof CONDITIONS)[number];

export const LISTING_STATUSES = ["pending", "approved", "rejected", "sold", "active"] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const ORDER_STATUSES = ["pending", "confirmed", "shipped", "delivered", "cancelled", "refunded"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ["unpaid", "paid", "failed", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: Role;
  sellerStatus: SellerStatus | null;
  createdAt: Date;
};

export type PersonRef = { id: string; name: string; image: string | null };

export type UserDoc = {
  _id: ObjectId;
  name: string;
  email: string;
  image?: string | null;
  role?: Role;
  sellerStatus?: SellerStatus | null;
  businessName?: string | null;
  businessDescription?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  portfolioUrl?: string | null;
  coverImage?: string | null;
  bio?: string | null;
  isBanned?: boolean;
  wishlist?: ObjectId[];
  theme?: string | null;
  followerCount?: number;
  followingCount?: number;
  lastSeenAt?: Date | null;
  showLastSeen?: boolean;
  seed?: boolean;
  createdAt: Date;
  updatedAt: Date;
};
