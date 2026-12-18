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

export type CategoryDoc = {
  _id: ObjectId;
  name: string;
  slug: string;
  description: string;
  image: string;
  isActive: boolean;
  suggestedBy?: ObjectId | null;
  seed?: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export const LISTING_KINDS = ["original", "print"] as const;
export type ListingKind = (typeof LISTING_KINDS)[number];

export type ListingImage = { url: string; thumb?: string; width?: number; height?: number; alt?: string };

export type OriginalCredit = {
  artist: string;
  title: string;
  date: string;
  medium: string;
  holder: string;
  sourceUrl: string;
  license: string;
};

export type SellerSnapshot = {
  id: ObjectId;
  name: string;
  image: string | null;
  businessName: string | null;
  city: string | null;
  suspended?: boolean;
};

export type ListingDoc = {
  _id: ObjectId;
  title: string;
  description: string;
  images: ListingImage[];
  price: number;
  categoryId: ObjectId;
  category: { name: string; slug: string };
  categoryPending?: boolean;
  condition: Condition;
  location: string;
  sellerId: ObjectId;
  seller: SellerSnapshot;
  status: ListingStatus;
  isFeatured: boolean;
  views: number;
  kind: ListingKind;
  medium: string;
  widthCm: number;
  heightCm: number;
  depthCm: number | null;
  year: number | null;
  framed: boolean;
  edition: string | null;
  original: OriginalCredit | null;
  deliveryFee: number;
  rejectionReason: string | null;
  hold: { orderId: ObjectId; until: Date } | null;
  seed?: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export const APPLICATION_STATUSES = ["pending", "approved", "rejected"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export type SellerApplicationDoc = {
  _id: ObjectId;
  userId: ObjectId;
  applicant: { name: string; email: string; image: string | null };
  businessName: string;
  businessDescription: string;
  nidOrDocument: string;
  authorshipProof: string[];
  portfolioUrl: string | null;
  status: ApplicationStatus;
  rejectionReason: string | null;
  reviewedBy: ObjectId | null;
  reviewedAt: Date | null;
  seed?: boolean;
  createdAt: Date;
};
