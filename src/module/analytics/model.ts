import type { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";

function monthsBack(count: number) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (count - 1), 1));
}

async function adminOverview() {
  const db = getDB();
  const since = monthsBack(6);
  const [users, listingStatus, applications, orderStats, monthlyListings, monthlyOrders, topCategories] = await Promise.all([
    db
      .collection("user")
      .aggregate([
        { $group: { _id: { role: "$role", sellerStatus: "$sellerStatus" }, n: { $sum: 1 }, banned: { $sum: { $cond: ["$isBanned", 1, 0] } } } },
        { $project: { _id: 0, role: { $ifNull: ["$_id.role", "user"] }, sellerStatus: "$_id.sellerStatus", n: 1, banned: 1 } },
      ])
      .toArray(),
    db
      .collection("listings")
      .aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }, { $project: { _id: 0, status: "$_id", n: 1 } }])
      .toArray(),
    db.collection("sellerApplications").countDocuments({ status: "pending" }),
    db
      .collection("orders")
      .aggregate([
        {
          $group: {
            _id: null,
            orders: { $sum: 1 },
            paid: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] } },
            revenue: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0] } },
          },
        },
        { $project: { _id: 0, orders: 1, paid: 1, revenue: 1, platformFee: { $round: [{ $multiply: ["$revenue", 0.12] }, 0] } } },
      ])
      .toArray(),
    db
      .collection("listings")
      .aggregate([
        { $match: { createdAt: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } }, n: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, month: "$_id", n: 1 } },
      ])
      .toArray(),
    db
      .collection("orders")
      .aggregate([
        { $match: { createdAt: { $gte: since }, paymentStatus: { $in: ["paid", "refunded"] } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } }, orders: { $sum: 1 }, revenue: { $sum: "$amount" } } },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, month: "$_id", orders: 1, revenue: 1 } },
      ])
      .toArray(),
    db
      .collection("listings")
      .aggregate([
        { $match: { status: { $in: ["approved", "sold"] } } },
        { $group: { _id: "$categoryId", n: { $sum: 1 }, views: { $sum: "$views" } } },
        { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "category" } },
        { $unwind: "$category" },
        { $project: { _id: 0, name: "$category.name", slug: "$category.slug", n: 1, views: 1 } },
        { $sort: { n: -1 } },
        { $limit: 8 },
      ])
      .toArray(),
  ]);
  return { users, listingStatus, pendingApplications: applications, orders: orderStats[0] ?? { orders: 0, paid: 0, revenue: 0, platformFee: 0 }, monthlyListings, monthlyOrders, topCategories, since };
}

async function sellerOverview(sellerId: ObjectId) {
  const db = getDB();
  const since = monthsBack(6);
  const [listingStatus, sales, monthly, views] = await Promise.all([
    db
      .collection("listings")
      .aggregate([{ $match: { sellerId } }, { $group: { _id: "$status", n: { $sum: 1 } } }, { $project: { _id: 0, status: "$_id", n: 1 } }])
      .toArray(),
    db
      .collection("orders")
      .aggregate([
        { $match: { sellerId } },
        {
          $group: {
            _id: null,
            orders: { $sum: 1 },
            revenue: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0] } },
            toShip: { $sum: { $cond: [{ $eq: ["$status", "confirmed"] }, 1, 0] } },
          },
        },
        { $project: { _id: 0, orders: 1, revenue: 1, toShip: 1, earnings: { $round: [{ $multiply: ["$revenue", 0.88] }, 0] } } },
      ])
      .toArray(),
    db
      .collection("orders")
      .aggregate([
        { $match: { sellerId, paymentStatus: "paid", createdAt: { $gte: since } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } }, revenue: { $sum: "$amount" }, orders: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, month: "$_id", revenue: 1, orders: 1 } },
      ])
      .toArray(),
    db
      .collection("listings")
      .aggregate([{ $match: { sellerId } }, { $group: { _id: null, views: { $sum: "$views" } } }])
      .toArray(),
  ]);
  return {
    listingStatus,
    sales: sales[0] ?? { orders: 0, revenue: 0, toShip: 0, earnings: 0 },
    monthly,
    views: views[0]?.views ?? 0,
    since,
  };
}

export const analyticsModel = { adminOverview, sellerOverview };
