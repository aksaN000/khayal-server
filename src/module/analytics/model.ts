import type { Document, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import { realOnly } from "../site/model.js";

export const RANGES = { "7d": 7, "30d": 30, "90d": 90, "12m": 365 } as const;
export type Range = keyof typeof RANGES;

const TZ = "Asia/Dhaka";
const OPEN_PROBLEM = { problem: { $ne: null }, "problem.decision": null };
const DAY = 24 * 60 * 60 * 1000;

function window(range: Range) {
  const now = new Date();
  const days = RANGES[range];
  const start = new Date(now.getTime() - days * DAY);
  const previousStart = new Date(start.getTime() - days * DAY);
  const unit = range === "12m" ? "month" : range === "90d" ? "week" : "day";
  return { now, start, previousStart, unit } as const;
}

type Metric = { current: number; previous: number; series: { t: string; v: number }[] };

// dated by when a thing happened: created for people and works, paid for money
async function metric(collection: string, match: Document, value: Document | number | string, range: Range, dateField = "createdAt"): Promise<Metric> {
  const { start, previousStart, unit } = window(range);
  const [result] = await getDB()
    .collection(collection)
    .aggregate([
      { $match: { ...match, ...(await realOnly()), [dateField]: { $gte: previousStart } } },
      {
        $facet: {
          current: [{ $match: { [dateField]: { $gte: start } } }, { $group: { _id: null, v: { $sum: value } } }],
          previous: [{ $match: { [dateField]: { $lt: start } } }, { $group: { _id: null, v: { $sum: value } } }],
          series: [
            { $match: { [dateField]: { $gte: start } } },
            { $group: { _id: { $dateTrunc: { date: `$${dateField}`, unit, timezone: TZ } }, v: { $sum: value } } },
            { $sort: { _id: 1 } },
            { $project: { _id: 0, t: { $dateToString: { date: "$_id", format: "%Y-%m-%d", timezone: TZ } }, v: 1 } },
          ],
        },
      },
    ])
    .toArray();
  return {
    current: result?.current[0]?.v ?? 0,
    previous: result?.previous[0]?.v ?? 0,
    series: (result?.series ?? []) as Metric["series"],
  };
}

function bucketKeys(range: Range) {
  const { start, now, unit } = window(range);
  const keys: string[] = [];
  const cursor = new Date(start);
  const fmt = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  if (unit === "month") {
    cursor.setUTCDate(1);
    while (cursor <= now) {
      keys.push(`${fmt(cursor).slice(0, 7)}-01`);
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  } else {
    // walk Dhaka calendar days (held as UTC midnights), so the keys match $dateTrunc in Dhaka time at any hour;
    // weeks start on Sunday, as $dateTrunc's weeks do
    const step = unit === "week" ? 7 : 1;
    const day = new Date(`${fmt(start)}T00:00:00Z`);
    const last = new Date(`${fmt(now)}T00:00:00Z`);
    if (unit === "week") day.setUTCDate(day.getUTCDate() - day.getUTCDay());
    while (day <= last) {
      keys.push(day.toISOString().slice(0, 10));
      day.setUTCDate(day.getUTCDate() + step);
    }
  }
  return { keys, unit };
}

function fill(series: Metric["series"], keys: string[]) {
  const map = new Map(series.map((point) => [point.t, point.v]));
  return keys.map((t) => ({ t, v: map.get(t) ?? 0 }));
}

// the activity feed's words for an order's state, the same ones the orders list uses
const ORDER_WORDS: Record<string, string> = { pending: "waiting for payment", confirmed: "paid, to be shipped", shipped: "on the way", delivered: "delivered", cancelled: "cancelled", refunded: "refunded" };

async function activity(sellerId?: ObjectId) {
  const db = getDB();
  const real = sellerId ? {} : await realOnly();
  const listingMatch = sellerId ? { sellerId } : real;
  const [works, applications, orders, reviews, people, messages] = await Promise.all([
    db
      .collection("listings")
      .find(listingMatch, { projection: { title: 1, status: 1, kind: 1, createdAt: 1, updatedAt: 1, approvedAt: 1, "seller.name": 1 } })
      .sort({ updatedAt: -1 })
      .limit(8)
      .toArray(),
    sellerId ? [] : db.collection("sellerApplications").find(real, { projection: { type: 1, applicant: 1, businessName: 1, status: 1, createdAt: 1 } }).sort({ createdAt: -1 }).limit(5).toArray(),
    db
      .collection("orders")
      .find(sellerId ? { sellerId } : real, { projection: { "listing.title": 1, status: 1, amount: 1, createdAt: 1, updatedAt: 1, timeline: { $slice: -2 } } })
      .sort({ updatedAt: -1 })
      .limit(8)
      .toArray(),
    db
      .collection("reviews")
      .find(sellerId ? { sellerId } : real, { projection: { rating: 1, "reviewer.name": 1, createdAt: 1, listingId: 1 } })
      .sort({ createdAt: -1 })
      .limit(5)
      .toArray(),
    sellerId ? [] : db.collection("user").find(real, { projection: { name: 1, role: 1, createdAt: 1 } }).sort({ createdAt: -1 }).limit(5).toArray(),
    sellerId ? [] : db.collection("contactMessages").find(real, { projection: { name: 1, topic: 1, createdAt: 1 } }).sort({ createdAt: -1 }).limit(3).toArray(),
  ]);

  const base = sellerId ? "/dashboard/seller" : "/dashboard/admin";
  const events = [
    ...works.map((work) => ({
      type: "work",
      // the moment that matches the words: sent for review when it was added, live when it was approved;
      // updatedAt alone moves with any later edit and made old works read as new
      at: work.status === "pending" ? work.createdAt : work.status === "approved" ? (work.approvedAt ?? work.createdAt) : (work.updatedAt ?? work.createdAt),
      text:
        work.status === "pending"
          ? `“${work.title}” is waiting for review`
          : work.status === "rejected"
            ? `“${work.title}” needs changes`
            : work.status === "sold"
              ? work.kind === "print"
                ? `Every print of “${work.title}” was collected`
                : `“${work.title}” was collected`
              : `“${work.title}” is live`,
      by: sellerId ? null : work.seller?.name ?? null,
      // a work on view opens on its own page; one waiting or turned back opens in the list where it can be acted on
      href: ["approved", "sold"].includes(work.status) ? `/listings/${String(work._id)}` : `${base}/listings?status=${work.status}`,
    })),
    ...applications.map((app) => ({
      type: "application",
      at: app.createdAt,
      text: `${app.type === "verify" ? `${app.applicant?.name ?? "Someone"} asked to be verified as an artist` : `${app.businessName ?? app.applicant?.name ?? "Someone"} applied to open a shop`}${app.status === "pending" ? "" : ` (${app.status})`}`,
      by: null,
      href: `${base}/sellers`,
    })),
    ...orders.map((order) => {
      // an order's latest event, with its own time: a reply to a problem is not a new delivery
      const [before, last] = (order.timeline ?? []).length > 1 ? order.timeline : [null, order.timeline?.[0]];
      const title = `“${order.listing?.title ?? "a work"}”`;
      const changed = !last || !before || before.status !== last.status;
      return {
        type: "order",
        at: last?.at ?? order.updatedAt ?? order.createdAt,
        text: changed ? `Order for ${title} is ${ORDER_WORDS[order.status] ?? order.status}` : `Order for ${title}: ${last.note.charAt(0).toLowerCase()}${last.note.slice(1).replace(/\.$/, "")}`,
        by: null,
        href: `${base}/${sellerId ? "sales" : "orders"}?order=${String(order._id)}`,
      };
    }),
    ...reviews.map((review) => ({
      type: "review",
      at: review.createdAt,
      text: `${review.reviewer?.name ?? "A collector"} left a ${review.rating}-star review`,
      by: null,
      href: sellerId ? `/artists/${String(sellerId)}` : `${base}/reviews`,
    })),
    ...people.map((person) => ({
      type: "person",
      at: person.createdAt,
      text: `${person.name} joined as ${person.role === "seller" ? "an artist" : person.role === "admin" ? "an admin" : "an explorer"}`,
      by: null,
      href: `${base}/users?search=${encodeURIComponent(person.name)}`,
    })),
    ...messages.map((message) => ({ type: "message", at: message.createdAt, text: `${message.name} wrote about “${message.topic}”`, by: null, href: `${base}/messages` })),
  ];
  return events.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 12);
}

// what buyers paid and kept paid: refunds taken off, and cancelled orders (a refund still to finish by hand) left out
const KEPT_SALES = { paymentStatus: "paid", status: { $ne: "cancelled" } };
const KEPT_AMOUNT = { $subtract: ["$amount", { $ifNull: ["$refundedAmount", 0] }] };

async function adminOverview(range: Range) {
  const real = await realOnly();
  const db = getDB();
  const [people, works, orders, revenue, fees, listingStatus, topCategories, pendingWorks, oldestPending, pendingApplications, newMessages, openReports, lateShipments, events, openProblems, failedRefunds] =
    await Promise.all([
      metric("user", {}, 1, range),
      metric("listings", {}, 1, range),
      // the same orders the sales value counts: paid and kept, so the two cards agree
      metric("orders", KEPT_SALES, 1, range, "paidAt"),
      metric("orders", KEPT_SALES, KEPT_AMOUNT, range, "paidAt"),
      metric("orders", KEPT_SALES, "$fee", range, "paidAt"),
      db.collection("listings").aggregate([{ $match: real }, { $group: { _id: "$status", n: { $sum: 1 } } }, { $project: { _id: 0, status: "$_id", n: 1 } }]).toArray(),
      db
        .collection("listings")
        .aggregate([
          { $match: { ...real, status: { $in: ["approved", "sold"] }, customFor: null } },
          { $group: { _id: "$categoryId", n: { $sum: 1 }, views: { $sum: "$views" } } },
          { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "category" } },
          { $unwind: "$category" },
          { $project: { _id: 0, name: "$category.name", slug: "$category.slug", n: 1, views: 1 } },
          // ties go by name, so the last bars do not swap places from one load to the next
          { $sort: { n: -1, name: 1 } },
          { $limit: 8 },
        ])
        .toArray(),
      db.collection("listings").countDocuments({ ...real, status: "pending" }),
      db.collection("listings").findOne({ status: "pending", ...real }, { sort: { updatedAt: 1 }, projection: { updatedAt: 1 } }),
      db.collection("sellerApplications").countDocuments({ ...real, status: "pending" }),
      db.collection("contactMessages").countDocuments({ ...real, status: "new" }),
      db.collection("reports").countDocuments({ ...real, status: "open" }),
      db.collection("orders").countDocuments({ ...real, status: "confirmed", paidAt: { $lt: new Date(Date.now() - 3 * DAY) } }),
      activity(),
      db.collection("orders").countDocuments({ ...OPEN_PROBLEM, ...real }),
      // cancelled but still paid: the gateway did not confirm the refund, so it is finished by hand
      db.collection("orders").countDocuments({ ...real, status: "cancelled", paymentStatus: "paid" }),
    ]);
  const { keys, unit } = bucketKeys(range);
  return {
    range,
    unit,
    kpis: {
      people: { ...people, series: fill(people.series, keys) },
      works: { ...works, series: fill(works.series, keys) },
      orders: { ...orders, series: fill(orders.series, keys) },
      revenue: { ...revenue, series: fill(revenue.series, keys) },
      fees: { ...fees, series: fill(fees.series, keys) },
    },
    attention: {
      pendingWorks,
      oldestPendingSince: oldestPending?.updatedAt ?? null,
      pendingApplications,
      newMessages,
      openReports,
      lateShipments,
      openProblems,
      failedRefunds,
    },
    listingStatus,
    topCategories,
    activity: events,
  };
}

async function sellerOverview(sellerId: ObjectId, range: Range) {
  const db = getDB();
  const [orders, earnings, works, listingStatus, totals, topWorks, ratings, user, toShip, rejected, events, problems, collected] = await Promise.all([
    metric("orders", { sellerId, paymentStatus: { $in: ["paid", "refunded"] } }, 1, range, "paidAt"),
    // earned once the work is on its way: shipped or delivered, less anything refunded
    metric("orders", { sellerId, paymentStatus: "paid", status: { $in: ["shipped", "delivered"] } }, { $max: [0, { $subtract: ["$sellerEarning", { $ifNull: ["$refundedAmount", 0] }] }] }, range, "paidAt"),
    metric("listings", { sellerId }, 1, range),
    db
      .collection("listings")
      .aggregate([{ $match: { sellerId } }, { $group: { _id: "$status", n: { $sum: 1 } } }, { $project: { _id: 0, status: "$_id", n: 1 } }])
      .toArray(),
    db
      .collection("listings")
      .aggregate([
        { $match: { sellerId } },
        { $group: { _id: null, views: { $sum: "$views" }, value: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, "$price", 0] } } } },
      ])
      .toArray(),
    db
      .collection("listings")
      .find({ sellerId, status: { $in: ["approved", "sold"] } }, { projection: { title: 1, views: 1, price: 1, status: 1, images: { $slice: 1 } } })
      .sort({ views: -1 })
      .limit(5)
      .toArray(),
    db
      .collection("reviews")
      .aggregate([
        { $match: { sellerId, isHidden: { $ne: true } } },
        { $group: { _id: "$rating", n: { $sum: 1 } } },
        { $project: { _id: 0, rating: "$_id", n: 1 } },
        { $sort: { rating: -1 } },
      ])
      .toArray(),
    db.collection("user").findOne({ _id: sellerId }),
    db.collection("orders").countDocuments({ sellerId, status: "confirmed" }),
    db.collection("listings").countDocuments({ sellerId, status: "rejected" }),
    activity(sellerId),
    db.collection("orders").countDocuments({ sellerId, ...OPEN_PROBLEM, "problem.artistReply": null }),
    db.collection("orders").countDocuments({ sellerId, status: { $in: ["confirmed", "shipped", "delivered"] } }),
  ]);
  const { keys, unit } = bucketKeys(range);
  const live = listingStatus.find((row) => row.status === "approved")?.n ?? 0;
  const checklist = [
    { key: "image", label: "Add a profile photo", done: Boolean(user?.image), href: "/dashboard/seller/profile" },
    { key: "cover", label: "Add a cover image for your page", done: Boolean(user?.coverImage), href: "/dashboard/seller/profile" },
    { key: "bio", label: user?.kind === "studio" ? "Write a few lines about the studio" : "Write a short artist statement", done: Boolean(user?.bio || user?.businessDescription), href: "/dashboard/seller/profile" },
    { key: "city", label: "Say which city you work in", done: Boolean(user?.city), href: "/dashboard/seller/profile" },
    { key: "phone", label: "Add a phone number for couriers", done: Boolean(user?.phone), href: "/dashboard/seller/profile" },
    { key: "works", label: "Have at least 3 live works", done: live >= 3, href: "/dashboard/seller/listings/create" },
    // a studio ships through its members, and its settings page has no phone of its own
  ].filter((step) => !(user?.kind === "studio" && step.key === "phone"));
  const reviewCount = ratings.reduce((sum, row) => sum + row.n, 0);
  return {
    range,
    unit,
    kpis: {
      orders: { ...orders, series: fill(orders.series, keys) },
      earnings: { ...earnings, series: fill(earnings.series, keys) },
      works: { ...works, series: fill(works.series, keys) },
    },
    totals: { views: totals[0]?.views ?? 0, sold: collected, liveValue: totals[0]?.value ?? 0, live },
    attention: { toShip, rejected, problems, pending: listingStatus.find((row) => row.status === "pending")?.n ?? 0 },
    listingStatus,
    topWorks,
    ratings: {
      count: reviewCount,
      average: reviewCount ? ratings.reduce((sum, row) => sum + row.rating * row.n, 0) / reviewCount : null,
      breakdown: [5, 4, 3, 2, 1].map((rating) => ({ rating, n: ratings.find((row) => row.rating === rating)?.n ?? 0 })),
    },
    checklist,
    activity: events,
  };
}

async function userOverview(userId: ObjectId) {
  const db = getDB();
  const user = await db.collection("user").findOne({ _id: userId }, { projection: { wishlist: 1, image: 1, city: 1, phone: 1, address: 1, role: 1, followerCount: 1 } });
  const saved: ObjectId[] = user?.wishlist ?? [];
  const [orderStatus, spend, recentOrders, reviews, taste, savedTotals, application, posts] = await Promise.all([
    db
      .collection("orders")
      .aggregate([{ $match: { buyerId: userId } }, { $group: { _id: "$status", n: { $sum: 1 } } }, { $project: { _id: 0, status: "$_id", n: 1 } }])
      .toArray(),
    metric("orders", { buyerId: userId, paymentStatus: "paid" }, "$amount", "12m"),
    db
      .collection("orders")
      .find({ buyerId: userId }, { projection: { "listing.title": 1, "listing.image": 1, amount: 1, status: 1, createdAt: 1 } })
      .sort({ createdAt: -1 })
      .limit(5)
      .toArray(),
    db.collection("reviews").countDocuments({ reviewerId: userId }),
    db
      .collection("listings")
      .aggregate([
        { $match: { _id: { $in: saved } } },
        { $group: { _id: "$category.name", n: { $sum: 1 } } },
        { $sort: { n: -1 } },
        { $project: { _id: 0, name: "$_id", n: 1 } },
      ])
      .toArray(),
    db
      .collection("listings")
      .aggregate([
        { $match: { _id: { $in: saved } } },
        {
          $group: {
            _id: null,
            value: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, "$price", 0] } },
            available: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] } },
            gone: { $sum: { $cond: [{ $eq: ["$status", "sold"] }, 1, 0] } },
            studios: { $addToSet: "$sellerId" },
          },
        },
        { $project: { _id: 0, value: 1, available: 1, gone: 1, studios: { $size: "$studios" } } },
      ])
      .toArray(),
    db.collection("sellerApplications").findOne({ userId }, { sort: { createdAt: -1 }, projection: { type: 1, businessName: 1, status: 1, rejectionReason: 1, createdAt: 1 } }),
    // what an artist shares, for the "Your art" row on their overview
    db
      .collection("posts")
      .aggregate([
        { $match: { authorId: userId, isHidden: { $ne: true } } },
        { $group: { _id: null, count: { $sum: 1 }, appreciations: { $sum: { $ifNull: ["$appreciationCount", 0] } }, comments: { $sum: { $ifNull: ["$commentCount", 0] } } } },
      ])
      .toArray(),
  ]);
  const count = (statuses: string[]) => orderStatus.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + row.n, 0);
  const orders = orderStatus.reduce((sum, row) => sum + row.n, 0);
  const { keys } = bucketKeys("12m");
  const journey = [
    { key: "photo", label: "Add a profile photo", done: Boolean(user?.image), href: "/dashboard/user/profile" },
    { key: "city", label: "Add your city and address for delivery", done: Boolean(user?.city && user?.address), href: "/dashboard/user/profile" },
    { key: "save", label: "Save a work you love", done: saved.length > 0, href: "/listings" },
    { key: "order", label: "Bring home your first work", done: orders > 0, href: "/listings" },
    { key: "review", label: "Leave a review for a studio", done: reviews > 0, href: "/dashboard/user/orders" },
  ];
  return {
    // purchases are paid orders: a checkout that was never paid, or one refunded in full, is not counted
    orders: { total: count(["confirmed", "shipped", "delivered", "completed"]), inProgress: count(["pending", "confirmed", "shipped"]), toConfirm: count(["shipped"]), delivered: count(["delivered", "completed"]) },
    spend: { ...spend, series: fill(spend.series, keys) },
    reviews,
    saved: { count: saved.length, ...(savedTotals[0] ?? { value: 0, available: 0, gone: 0, studios: 0 }) },
    taste,
    recentOrders,
    application,
    journey,
    art: { followers: user?.followerCount ?? 0, posts: posts[0]?.count ?? 0, appreciations: posts[0]?.appreciations ?? 0, comments: posts[0]?.comments ?? 0 },
  };
}

async function badges(role: string, userId: ObjectId) {
  const db = getDB();
  if (role === "admin") {
    const real = await realOnly();
    const [works, applications, messages, reports, orders, suggested, problems, shows] = await Promise.all([
      db.collection("listings").countDocuments({ ...real, status: "pending" }),
      db.collection("sellerApplications").countDocuments({ ...real, status: "pending" }),
      db.collection("contactMessages").countDocuments({ ...real, status: "new" }),
      db.collection("reports").countDocuments({ ...real, status: "open" }),
      db.collection("orders").countDocuments({ ...real, status: "confirmed", paidAt: { $lt: new Date(Date.now() - 3 * DAY) } }),
      db.collection("categories").countDocuments({ ...real, isActive: false, suggestedBy: { $type: "objectId" } }),
      db.collection("orders").countDocuments({ ...real, $or: [OPEN_PROBLEM, { status: "cancelled", paymentStatus: "paid" }] }),
      db.collection("shows").countDocuments({ ...real, status: "pending" }),
    ]);
    return {
      "/dashboard/admin/shows": shows,
      "/dashboard/admin/categories": suggested, "/dashboard/admin/listings": works, "/dashboard/admin/sellers": applications, "/dashboard/admin/messages": messages, "/dashboard/admin/reports": reports, "/dashboard/admin/orders": orders + problems };
  }
  if (role === "seller") {
    const [rejected, toShip, problems] = await Promise.all([
      db.collection("listings").countDocuments({ sellerId: userId, status: "rejected" }),
      db.collection("orders").countDocuments({ sellerId: userId, status: "confirmed" }),
      db.collection("orders").countDocuments({ sellerId: userId, ...OPEN_PROBLEM, "problem.artistReply": null }),
    ]);
    const toConfirm = await db.collection("orders").countDocuments({ buyerId: userId, status: "shipped" });
    return { "/dashboard/seller/listings": rejected, "/dashboard/seller/sales": toShip + problems, "/dashboard/user/orders": toConfirm };
  }
  const toConfirm = await db.collection("orders").countDocuments({ buyerId: userId, status: "shipped" });
  return { "/dashboard/user/orders": toConfirm };
}

export const analyticsModel = { adminOverview, sellerOverview, userOverview, badges };
