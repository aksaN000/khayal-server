import type { ObjectId } from "mongodb";

export const ROLES = ["user", "seller", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const SELLER_STATUSES = ["pending", "approved", "rejected"] as const;
export type SellerStatus = (typeof SELLER_STATUSES)[number];

export const CONDITIONS = ["new", "like-new", "used", "refurbished"] as const;
export type Condition = (typeof CONDITIONS)[number];

// reserved: a custom piece offered to one person, never listed publicly
export const LISTING_STATUSES = ["pending", "approved", "rejected", "sold", "active", "reserved"] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const ORDER_STATUSES = ["pending", "confirmed", "shipped", "delivered", "cancelled", "refunded"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ["unpaid", "paid", "failed", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const STUDIO_PERMISSIONS = ["works", "orders", "messages", "posts", "shows", "team", "settings"] as const;
export type StudioPermission = (typeof STUDIO_PERMISSIONS)[number];

export type ActingFor = { personId: string; personName: string; owner: boolean; permissions: StudioPermission[] };

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: Role;
  sellerStatus: SellerStatus | null;
  createdAt: Date;
  actingFor?: ActingFor;
};

export type PersonRef = { id: string; name: string; image: string | null };

export const COMMENTS_FROM = ["everyone", "following", "nobody"] as const;
export type CommentsFrom = (typeof COMMENTS_FROM)[number];
export const NOTIFY_PREFS = ["follows", "comments", "appreciations", "newWorks", "reviews", "messages"] as const;
export type NotifyPref = (typeof NOTIFY_PREFS)[number];

export type StudioRole = { _id: ObjectId; name: string; permissions: StudioPermission[]; showOnPage: boolean };
export type StudioMember = { userId: ObjectId; roleId: ObjectId | null; joinedAt: Date };

export type StudioInviteDoc = {
  _id: ObjectId;
  studioId: ObjectId;
  userId: ObjectId;
  roleId: ObjectId | null;
  invitedBy: ObjectId;
  createdAt: Date;
};

export type UserDoc = {
  _id: ObjectId;
  kind?: "person" | "studio";
  ownerId?: ObjectId;
  members?: StudioMember[];
  roles?: StudioRole[];
  name: string;
  email: string;
  image?: string | null;
  role?: Role;
  sellerStatus?: SellerStatus | null;
  businessName?: string | null;
  businessDescription?: string | null;
  makesArt?: boolean;
  artistVerified?: boolean;
  profileCover?: string | null;
  followersPublic?: boolean;
  followingPublic?: boolean;
  hidden?: boolean;
  commentsFrom?: CommentsFrom;
  messagesFrom?: CommentsFrom;
  showCity?: boolean;
  // more privacy choices; every one defaults to the open behaviour when unset
  readReceipts?: boolean;
  reviewsAs?: "name" | "city";
  invitesFrom?: CommentsFrom;
  showStudios?: boolean;
  noIndex?: boolean;
  commissions?: { open: boolean; note: string };
  // hidden by Live mode; Demo mode shows it again
  sampleHidden?: boolean;
  personalize?: boolean;
  notify?: Partial<Record<NotifyPref, boolean>>;
  blocked?: ObjectId[];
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

export type ListingImage = { url: string; thumb?: string; zoom?: string; width?: number; height?: number; alt?: string };

export type OriginalCredit = {
  artist: string;
  title: string;
  date: string;
  medium: string;
  holder: string;
  sourceUrl: string;
  license: string;
  // the holding museum's own note about the original, with its licence (CC0 or CC BY 4.0)
  note?: { text: string; source: string; license: string } | null;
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
  // the main colours of the first image, and the colour families they make (for browsing by colour)
  palette?: { hex: string; share: number }[] | null;
  colours?: string[];
  price: number;
  categoryId: ObjectId;
  category: { name: string; slug: string
  // hidden by the team (a report or a closed shop): where the work was, so it can be put back
  hiddenFrom?: ListingDoc["status"];
  shopClosed?: boolean;
};
  categoryPending?: boolean;
  condition: Condition;
  location: string;
  sellerId: ObjectId;
  seller: SellerSnapshot;
  status: ListingStatus;
  isFeatured: boolean;
  // when it was last featured, for the one-week setting
  featuredAt?: Date | null;
  views: number;
  kind: ListingKind;
  medium: string;
  widthCm: number;
  heightCm: number;
  depthCm: number | null;
  year: number | null;
  framed: boolean;
  editionSize: number | null;
  stock: number;
  // print numbers given out so far, numbers freed by cancelled orders, and the number of the latest sale
  editionIssued?: number;
  editionFree?: number[];
  lastEdition?: number;
  original: OriginalCredit | null;
  deliveryFee: number;
  rejectionReason: string | null;
  holds: { orderId: ObjectId; until: Date }[];
  appreciationCount?: number;
  commentCount?: number;
  approvedAt?: Date | null;
  seed?: boolean;
  createdAt: Date;
  updatedAt: Date;
  // who made a studio's work: one of its people (with their account) or someone not on Khayal
  credit?: { userId: ObjectId | null; name: string } | null;
  // a custom piece: made for this one person, offered in a conversation
  customFor?: ObjectId | null;
  conversationId?: ObjectId | null;
};

export const APPLICATION_STATUSES = ["pending", "approved", "rejected"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_TYPES = ["verify", "shop"] as const;
export type ApplicationType = (typeof APPLICATION_TYPES)[number];

export type SellerApplicationDoc = {
  _id: ObjectId;
  userId: ObjectId;
  type: ApplicationType;
  applicant: { name: string; email: string; image: string | null };
  businessName: string | null;
  businessDescription: string;
  nidOrDocument: string | null;
  // set once the application is decided and the ID photo is removed from it
  idChecked?: boolean;
  authorshipProof: string[];
  portfolioUrl: string | null;
  status: ApplicationStatus;
  rejectionReason: string | null;
  reviewedBy: ObjectId | null;
  reviewedAt: Date | null;
  seed?: boolean;
  createdAt: Date;
};

export const PAYMENT_METHODS = ["stripe", "sslcommerz"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type ShippingAddress = { name: string; phone: string; address: string; city: string };

// byName: the team member who acted for a studio, so the studio can see who did what
export type OrderEvent = { status: string; at: Date; note: string; by: "buyer" | "artist" | "admin" | "system"; byName?: string };

export type OrderProblem = {
  reason: string;
  photos: string[];
  reportedAt: Date;
  artistReply: string | null;
  repliedAt: Date | null;
  decision: { outcome: "full" | "partial" | "none"; amount: number; note: string; decidedAt: Date } | null;
};

export type OrderDoc = {
  _id: ObjectId;
  buyerId: ObjectId;
  sellerId: ObjectId;
  listingId: ObjectId;
  buyer: { name: string; email: string };
  seller: { name: string; businessName: string | null };
  listing: { title: string; image: string; kind: ListingKind; edition: string | null; editionSize?: number | null; artist: string | null };
  price: number;
  deliveryFee: number;
  amount: number;
  fee: number;
  sellerEarning: number;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  method: PaymentMethod;
  shippingAddress: ShippingAddress;
  holdUntil: Date | null;
  gatewaySessionId: string | null;
  checkoutUrl: string | null;
  courier: string | null;
  trackingNote: string | null;
  // photos of the packed parcel, taken when it was shipped
  parcelPhotos?: string[];
  refundedAmount: number;
  problem: OrderProblem | null;
  reviewed: boolean;
  timeline: OrderEvent[];
  paidAt: Date | null;
  shippedAt: Date | null;
  deliveredAt: Date | null;
  seed?: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type RefundRecord = { reference: string; amount: number; reason: string; at: Date };

export type PaymentDoc = {
  _id: ObjectId;
  orderId: ObjectId;
  buyerId: ObjectId;
  sellerId: ObjectId;
  transactionId: string;
  gatewayRef: string | null;
  amount: number;
  currency: string;
  method: PaymentMethod;
  status: "pending" | "paid" | "failed" | "refunded";
  refunded: number;
  refunds: RefundRecord[];
  gatewayResponse: Record<string, unknown> | null;
  seed?: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type ReviewDoc = {
  _id: ObjectId;
  orderId: ObjectId;
  reviewerId: ObjectId;
  reviewer: { name: string; image: string | null };
  sellerId: ObjectId;
  listingId: ObjectId;
  listing: { title: string; image: string };
  // a review of a custom piece: shown without the piece, which only its person may see
  custom?: boolean;
  // its writer is suspended, so it is left out of public lists until they are back
  reviewerBanned?: boolean;
  rating: number;
  comment: string;
  isHidden: boolean;
  hiddenReason: string | null;
  seed?: boolean;
  createdAt: Date;
};

export type NotificationDoc = {
  _id: ObjectId;
  userId: ObjectId;
  type: string;
  message: string;
  link: string;
  read: boolean;
  createdAt: Date;
  // set when the note reached a member on a studio's behalf, so it can say which studio it is about
  studio?: { id: ObjectId; name: string };
};

export const POST_KINDS = ["post", "process", "sketch", "finished", "visit", "thought", "other"] as const;
export type PostKind = (typeof POST_KINDS)[number];

export type AuthorType = "artist" | "studio" | "member";

export type AuthorSnapshot = { id: ObjectId; name: string; image: string | null; businessName: string | null; isArtist: boolean; type: AuthorType; city: string | null };

export type PostImage = { url: string; thumb?: string; width?: number; height?: number; label?: string; alt?: string };

export type PostDoc = {
  _id: ObjectId;
  authorId: ObjectId;
  author: AuthorSnapshot;
  kind: PostKind;
  customKind?: string | null;
  caption: string;
  images: PostImage[];
  postedAs: "self" | "studio";
  postedBy?: { id: ObjectId; name: string } | null;
  linkedListingId: ObjectId | null;
  linkedListing: { title: string; price: number; image: string; status: string } | null;
  appreciationCount: number;
  commentCount: number;
  views: number;
  pinned: boolean;
  editedAt: Date | null;
  isHidden: boolean;
  hiddenReason: string | null;
  authorBanned?: boolean;
  authorHidden?: boolean;
  seed?: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export const TARGET_TYPES = ["post", "listing"] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

export type CommentDoc = {
  _id: ObjectId;
  targetType: TargetType;
  targetId: ObjectId;
  authorId: ObjectId;
  author: { name: string; image: string | null; isArtist: boolean; asStudio?: boolean };
  parentId: ObjectId | null;
  text: string;
  // the member who wrote it when it was written as a studio
  postedBy?: { id: ObjectId; name: string } | null;
  isHidden: boolean;
  authorBanned?: boolean;
  seed?: boolean;
  createdAt: Date;
};

export type AppreciationDoc = { _id: ObjectId; userId: ObjectId; targetType: TargetType; targetId: ObjectId; seed?: boolean; createdAt: Date };

export type FollowDoc = { _id: ObjectId; followerId: ObjectId; followingId: ObjectId; seed?: boolean; createdAt: Date };

export const REPORT_TARGETS = ["post", "comment", "user", "listing", "message", "collection"] as const;
export const REPORT_REASONS = ["spam", "abuse", "not-their-work", "inappropriate", "scam", "other"] as const;

export type ReportDoc = {
  _id: ObjectId;
  reporterId: ObjectId;
  reporter: { name: string };
  targetType: (typeof REPORT_TARGETS)[number];
  targetId: ObjectId;
  reason: (typeof REPORT_REASONS)[number];
  note: string;
  // writer: the member who wrote it, when it was written for a studio
  snapshot: { text: string; image: string | null; authorId: ObjectId | null; authorName: string | null; link: string; writerId?: ObjectId | null; writerName?: string | null };
  status: "open" | "actioned" | "dismissed";
  action: "hidden" | "banned" | "dismissed" | "restored" | null;
  resolvedBy: ObjectId | null;
  resolvedAt: Date | null;
  seed?: boolean;
  createdAt: Date;
};

export type ShowDoc = {
  _id: ObjectId;
  slug: string;
  title: string;
  subtitle: string;
  statement: string;
  curator: string;
  cover: { url: string; thumb?: string } | null;
  workIds: ObjectId[];
  opensAt: Date;
  closesAt: Date | null;
  published: boolean;
  // who curated it: a verified artist or a studio; null means the Khayal team
  curatorId?: ObjectId | null;
  status?: ShowStatus;
  reviewNote?: string | null;
  format?: ShowFormat;
  venue?: ShowVenue | null;
  receptionAt?: Date | null;
  receptionNote?: string;
  remindersSentAt?: Date | null;
  seed?: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export const SHOW_STATUSES = ["draft", "pending", "published", "rejected"] as const;
export type ShowStatus = (typeof SHOW_STATUSES)[number];
export type ShowFormat = "online" | "in-person";
export type ShowVenue = { name: string; address: string; city: string; mapUrl: string | null };
export type ShowReminderDoc = { _id: ObjectId; showId: ObjectId; userId: ObjectId; createdAt: Date };

export type MessageWork = { _id: ObjectId; title: string; image: string; sellerId: ObjectId };

export type ConversationDoc = {
  _id: ObjectId;
  key: string;
  participants: { userId: ObjectId; lastReadSeq: number; pinned?: boolean; muted?: boolean; archived?: boolean }[];
  lastSeq: number;
  lastMessage: { text: string; senderId: ObjectId; at: Date } | null;
  lastMessageAt: Date;
  createdAt: Date;
};

export type MessageDoc = {
  _id: ObjectId;
  conversationId: ObjectId;
  seq: number;
  senderId: ObjectId;
  clientId: string;
  text: string;
  work: MessageWork | null;
  sentBy?: { id: ObjectId; name: string } | null;
  images?: { url: string; thumb: string }[];
  replyTo?: { seq: number; text: string; senderId: ObjectId } | null;
  reactions?: { by: ObjectId; emoji: string }[];
  editedAt?: Date | null;
  unsentAt?: Date | null;
  updatedAt?: Date;
  createdAt: Date;
};

export const MESSAGE_REACTIONS = ["❤️", "👍", "😂", "😮", "😢", "🙏"] as const;
export const EDIT_MINUTES = 15;
export const UNSEND_MINUTES = 60;

// A named set of works someone gathered, kept to themselves or shared on their profile.
export type CollectionDoc = {
  _id: ObjectId;
  ownerId: ObjectId;
  name: string;
  note: string;
  workIds: ObjectId[];
  public: boolean;
  // taken off public view by the team after a report; only the team can put it back
  adminHidden?: boolean;
  seed?: boolean;
  createdAt: Date;
  updatedAt: Date;
};
