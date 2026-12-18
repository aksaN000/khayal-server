import type { Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import type { PaymentDoc, RefundRecord } from "../../types/index.js";

const payments = () => getDB().collection<PaymentDoc>("payments");

async function recordPaid(doc: Omit<PaymentDoc, "_id">) {
  await payments().updateOne({ transactionId: doc.transactionId }, { $setOnInsert: doc }, { upsert: true });
  return payments().findOne({ transactionId: doc.transactionId });
}

function findPaidForOrder(orderId: ObjectId) {
  return payments().findOne({ orderId, status: { $in: ["paid", "refunded"] } });
}

function reserveRefund(payment: PaymentDoc, amount: number) {
  return payments().findOneAndUpdate(
    { _id: payment._id, refunded: payment.refunded },
    { $inc: { refunded: amount }, $set: { updatedAt: new Date() } },
    { returnDocument: "after" },
  );
}

function undoRefund(id: ObjectId, amount: number) {
  return payments().updateOne({ _id: id }, { $inc: { refunded: -amount } });
}

function finishRefund(id: ObjectId, record: RefundRecord, fullyRefunded: boolean) {
  return payments().updateOne({ _id: id }, { $push: { refunds: record }, $set: { status: fullyRefunded ? "refunded" : "paid", updatedAt: new Date() } });
}

async function findMany(filter: Filter<PaymentDoc>, skip: number, limit: number) {
  const pipeline = [
    { $match: filter },
    { $sort: { createdAt: -1 as const } },
    {
      $facet: {
        items: [
          { $skip: skip },
          { $limit: limit },
          { $lookup: { from: "orders", localField: "orderId", foreignField: "_id", as: "order" } },
          {
            $project: {
              transactionId: 1,
              gatewayRef: 1,
              amount: 1,
              currency: 1,
              method: 1,
              status: 1,
              refunded: 1,
              refunds: 1,
              createdAt: 1,
              orderId: 1,
              order: { $first: { $map: { input: "$order", as: "o", in: { buyer: "$$o.buyer", seller: "$$o.seller", listing: "$$o.listing", status: "$$o.status", sellerEarning: "$$o.sellerEarning", fee: "$$o.fee" } } } },
            },
          },
        ],
        total: [{ $count: "n" }],
        sums: [{ $group: { _id: null, amount: { $sum: "$amount" }, refunded: { $sum: "$refunded" } } }],
      },
    },
  ];
  const [result] = await payments().aggregate(pipeline).toArray();
  return {
    items: result?.items ?? [],
    total: result?.total[0]?.n ?? 0,
    sums: { amount: result?.sums[0]?.amount ?? 0, refunded: result?.sums[0]?.refunded ?? 0 },
  };
}

export const paymentModel = { recordPaid, findPaidForOrder, reserveRefund, undoRefund, finishRefund, findMany };
