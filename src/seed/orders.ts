import { createHash } from "node:crypto";
import { type Db, ObjectId } from "mongodb";
import type { ListingDoc, NotificationDoc, OrderDoc, OrderEvent, PaymentDoc, ReviewDoc, UserDoc } from "../types/index.js";
import { sellerKind } from "../utils/artist.js";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const FEE_RATE = 0.12;

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const stableId = (value: string) => new ObjectId(hash(value).slice(0, 24));

const BUYERS = [
  { key: "rafiq", name: "Rafiq Hasan", city: "Dhaka", address: "Flat 4B, House 21, Road 11, Banani" },
  { key: "nabila", name: "Nabila Chowdhury", city: "Chattogram", address: "House 7, Lane 3, Khulshi" },
  { key: "shuvo", name: "Shuvo Das", city: "Sylhet", address: "Zindabazar, near the old library" },
  { key: "mehjabin", name: "Mehjabin Rahman", city: "Dhaka", address: "House 33, Road 27, Dhanmondi" },
  { key: "tanjim", name: "Tanjim Ahmed", city: "Rajshahi", address: "Shaheb Bazar, Ghoramara" },
  { key: "priya", name: "Priya Sen", city: "Khulna", address: "KDA Avenue, Sonadanga" },
  { key: "sabbir", name: "Sabbir Hossain", city: "Dhaka", address: "Sector 7, Road 18, Uttara" },
  { key: "lamia", name: "Lamia Karim", city: "Cumilla", address: "Kandirpar, Station Road" },
];

const COMMENTS: Record<number, string[]> = {
  5: [
    "Even better in person. The colours on the cotton paper are soft and deep, and the frame is beautifully finished.",
    "Packed with so much care: corner guards, two layers of board and a handwritten note. It now hangs in our living room.",
    "I bought this as a wedding gift and my friends could not stop looking at it. Thank you for answering all my questions.",
    "The print quality is excellent and it arrived two days after I paid. I will be back for another from this studio.",
    "Exactly as described, numbered and signed on the back. The mat makes it look like a museum piece.",
    "My mother loves it. She says it reminds her of her grandmother's house in the village.",
    "Beautiful detail. You can see every brush mark from the original. Delivery to Chattogram was quick.",
    "Second purchase from this studio and just as lovely as the first. Thoughtful packing again.",
    "The studio sent photos of the parcel before shipping, which I really appreciated. The work is stunning.",
    "It sits above my desk now and I look at it every morning. The paper has a lovely weight to it.",
    "Ordered for my parents' anniversary. It arrived wrapped in kraft paper with a little card. Perfect.",
    "Colours are true to the photos and the edition number is written neatly in pencil. Very professional.",
    "I was nervous about buying art online, but the whole process was calm and clear. Highly recommended.",
    "Gorgeous piece. The framing alone would have cost me more at a local shop.",
    "The colours hold up beautifully under our warm lights at home. It looks as if it has always been on that wall.",
    "Arrived in Barishal in perfect shape. The studio checked my address with me before shipping, which was kind.",
    "A gift for my sister's new flat. She kept unwrapping it to look again. Thank you for the careful framing.",
    "Sharp, quiet and beautifully printed. The card with the edition number is a lovely touch.",
    "I asked about the paper before ordering and got a patient, detailed answer. The print is even nicer than I hoped.",
  ],
  4: [
    "Lovely work and good quality paper. The courier took a day longer than expected, but the studio kept me informed.",
    "Very happy with it. The frame is a little darker than in the photos, but it suits the room.",
    "Good print, carefully packed. I wish the description had mentioned the white border, but it looks fine framed.",
    "Arrived safely and looks great on our office wall. A small scuff on the frame corner, nothing serious.",
    "Beautiful print. Delivery to Sylhet took four days, a bit slow, but it was packed very well.",
    "Happy with the quality. I would have liked an option for a thinner frame, but this one is handsome.",
    "The work is lovely. The studio replied a little late to my message, but everything was fine in the end.",
    "A handsome print. The edition card was missing from the parcel, but the studio posted it the same week.",
    "Very good overall. The hanging wire was a little loose, an easy fix at home.",
    "Rich, faithful colours. The glass catches some reflection near our window, so I may switch to a matte glaze.",
  ],
  3: ["The print is nice but the colours are cooler than I expected from the photos. The studio was polite about it."],
  2: ["It took over a week to ship and I had to ask twice for an update. The work itself is fine."],
};

type Plan = {
  buyer: string;
  studio: "rong" | "nodi" | "shilpa" | "alo" | "nadia";
  state: "confirmed" | "shipped" | "delivered" | "reviewed" | "refunded" | "problem" | "decided";
  days: number;
  rating?: number;
  method?: "stripe" | "sslcommerz";
  hidden?: string;
};

const PLANS: Plan[] = [
  { buyer: "demo", studio: "rong", state: "confirmed", days: 0.4 },
  { buyer: "demo", studio: "nodi", state: "shipped", days: 2.5 },
  { buyer: "demo", studio: "shilpa", state: "delivered", days: 9 },
  { buyer: "demo", studio: "alo", state: "reviewed", days: 41, rating: 5 },
  { buyer: "demo", studio: "rong", state: "reviewed", days: 96, rating: 4 },
  { buyer: "demo", studio: "nodi", state: "refunded", days: 23 },
  { buyer: "rafiq", studio: "rong", state: "confirmed", days: 1.2 },
  { buyer: "nabila", studio: "rong", state: "shipped", days: 3 },
  { buyer: "shuvo", studio: "rong", state: "problem", days: 5 },
  { buyer: "mehjabin", studio: "rong", state: "reviewed", days: 14, rating: 5 },
  { buyer: "tanjim", studio: "rong", state: "reviewed", days: 33, rating: 5 },
  { buyer: "priya", studio: "rong", state: "reviewed", days: 58, rating: 4 },
  { buyer: "sabbir", studio: "rong", state: "reviewed", days: 121, rating: 5 },
  { buyer: "lamia", studio: "rong", state: "reviewed", days: 187, rating: 3 },
  { buyer: "rafiq", studio: "rong", state: "delivered", days: 12 },
  { buyer: "nabila", studio: "nodi", state: "reviewed", days: 19, rating: 5 },
  { buyer: "shuvo", studio: "nodi", state: "reviewed", days: 67, rating: 4 },
  { buyer: "mehjabin", studio: "nodi", state: "reviewed", days: 143, rating: 5 },
  { buyer: "tanjim", studio: "nodi", state: "decided", days: 76 },
  { buyer: "priya", studio: "nodi", state: "reviewed", days: 212, rating: 5 },
  { buyer: "sabbir", studio: "nodi", state: "confirmed", days: 0.8 },
  { buyer: "lamia", studio: "nodi", state: "reviewed", days: 268, rating: 2, hidden: "Shared the studio owner's phone number in the review" },
  { buyer: "rafiq", studio: "shilpa", state: "reviewed", days: 27, rating: 5 },
  { buyer: "nabila", studio: "shilpa", state: "reviewed", days: 83, rating: 4 },
  { buyer: "shuvo", studio: "shilpa", state: "shipped", days: 1.8 },
  { buyer: "mehjabin", studio: "shilpa", state: "reviewed", days: 156, rating: 5 },
  { buyer: "tanjim", studio: "shilpa", state: "refunded", days: 49 },
  { buyer: "priya", studio: "shilpa", state: "reviewed", days: 231, rating: 5 },
  { buyer: "sabbir", studio: "shilpa", state: "reviewed", days: 301, rating: 4 },
  { buyer: "lamia", studio: "alo", state: "reviewed", days: 8, rating: 5 },
  { buyer: "rafiq", studio: "alo", state: "reviewed", days: 62, rating: 5 },
  { buyer: "mehjabin", studio: "nadia", state: "reviewed", days: 18, rating: 5 },
  { buyer: "priya", studio: "nadia", state: "reviewed", days: 33, rating: 5 },
  { buyer: "nabila", studio: "nadia", state: "delivered", days: 6 },
  { buyer: "nabila", studio: "alo", state: "confirmed", days: 1.6 },
  { buyer: "shuvo", studio: "alo", state: "reviewed", days: 112, rating: 4 },
  { buyer: "mehjabin", studio: "alo", state: "reviewed", days: 198, rating: 5 },
  { buyer: "tanjim", studio: "alo", state: "reviewed", days: 247, rating: 5 },
  { buyer: "priya", studio: "alo", state: "reviewed", days: 334, rating: 4 },
  // the artist demos collect too, never from a studio they belong to
  { buyer: "nadia", studio: "shilpa", state: "reviewed", days: 38, rating: 5 },
  { buyer: "nadia", studio: "rong", state: "shipped", days: 2 },
  { buyer: "nadia", studio: "alo", state: "delivered", days: 6 },
  { buyer: "tahmina", studio: "nodi", state: "reviewed", days: 64, rating: 4 },
  { buyer: "tahmina", studio: "shilpa", state: "confirmed", days: 1 },
];

const COURIERS = ["Pathao", "RedX", "Steadfast", "Paperfly", "Sundarban Courier"];

export async function seedOrders(db: Db, studioOwners: Map<string, ObjectId>, now: number) {
  const users = db.collection<UserDoc>("user");
  const listings = db.collection<ListingDoc>("listings");
  const orders = db.collection<OrderDoc>("orders");
  const payments = db.collection<PaymentDoc>("payments");
  const reviews = db.collection<ReviewDoc>("reviews");
  const notifications = db.collection<NotificationDoc & { seed?: boolean }>("notifications");

  await Promise.all([payments.deleteMany({ seed: true }), reviews.deleteMany({ seed: true }), notifications.deleteMany({ seed: true })]);
  await orders.deleteMany({ seed: true });

  const buyers = new Map<string, UserDoc>();
  for (const [key, email] of [["demo", "demo.user@khayal.art"], ["nadia", "demo.nadia@khayal.art"], ["tahmina", "demo.artist@khayal.art"]]) {
    const demo = await users.findOne({ email });
    if (demo) buyers.set(key, demo);
  }
  for (const buyer of BUYERS) {
    const _id = stableId(`buyer:${buyer.key}`);
    await users.updateOne(
      { _id },
      {
        $set: { name: buyer.name, email: `${buyer.key}.collector@sample.khayal.art`, city: buyer.city, address: buyer.address, role: "user", isBanned: false, seed: true, updatedAt: new Date(now) },
        $setOnInsert: { image: null, sellerStatus: null, createdAt: new Date(now - 360 * DAY), emailVerified: false, followerCount: 0, followingCount: 0 },
      },
      { upsert: true },
    );
    buyers.set(buyer.key, (await users.findOne({ _id }))!);
  }

  const pool = new Map<string, ListingDoc[]>();
  for (const [key, ownerId] of studioOwners) {
    const works = await listings.find({ sellerId: ownerId, status: "approved", seed: true }).toArray();
    pool.set(key, works.sort((a, b) => hash(String(a._id)).localeCompare(hash(String(b._id)))));
  }

  const used = new Map<string, number>();
  const commentUse = new Map<number, number>();
  let count = 0;

  for (const [index, plan] of PLANS.entries()) {
    const buyer = buyers.get(plan.buyer);
    const works = pool.get(plan.studio);
    if (!buyer || !works) continue;
    const position = used.get(plan.studio) ?? 0;
    const listing = works[position];
    if (!listing) continue;
    used.set(plan.studio, position + 1);

    const id = stableId(`order:${index}:${plan.buyer}:${plan.studio}`);
    const method = plan.method ?? "stripe";
    const at = (days: number) => new Date(now - days * DAY);
    const paidAt = at(plan.days);
    const created = new Date(paidAt.getTime() - 4 * 60 * 1000);
    const fee = Math.round(listing.price * FEE_RATE);
    const amount = listing.price + listing.deliveryFee;
    const courier = COURIERS[index % COURIERS.length];
    const shippedAt = ["confirmed", "refunded"].includes(plan.state) ? null : new Date(paidAt.getTime() + Math.min(plan.days * 0.4, 1.5) * DAY);
    const deliveredAt = ["reviewed", "delivered", "problem", "decided"].includes(plan.state) ? new Date(shippedAt!.getTime() + Math.min(plan.days * 0.3, 2.5) * DAY) : null;
    const methodName = method === "stripe" ? "card (Stripe)" : "SSLCommerz";
    const timeline: OrderEvent[] = [
      { status: "pending", at: created, note: "Checkout started. The work is held for 30 minutes.", by: "buyer" },
      { status: "confirmed", at: paidAt, note: `Paid ${amount.toLocaleString("en-IN")} taka by ${methodName}`, by: "buyer" },
    ];
    let status: OrderDoc["status"] = "confirmed";
    let paymentStatus: OrderDoc["paymentStatus"] = "paid";
    let refundedAmount = 0;
    let problem: OrderDoc["problem"] = null;
    const refunds: PaymentDoc["refunds"] = [];

    if (plan.state === "refunded") {
      const cancelledAt = new Date(paidAt.getTime() + 10 * HOUR);
      timeline.push({ status: "cancelled", at: cancelledAt, note: "The buyer cancelled before the work was shipped", by: "buyer" });
      timeline.push({ status: "refunded", at: cancelledAt, note: `${amount.toLocaleString("en-IN")} taka refunded in full`, by: "system" });
      refunds.push({ reference: `RF-${String(id).slice(-8).toUpperCase()}-1`, amount, reason: "buyer_cancelled", at: cancelledAt });
      status = "refunded";
      paymentStatus = "refunded";
      refundedAmount = amount;
    }
    if (shippedAt) {
      timeline.push({ status: "shipped", at: shippedAt, note: `Shipped with ${courier}. Consignment ${courier.slice(0, 2).toUpperCase()}-${parseInt(hash(String(id)).slice(0, 5), 16) % 90000 + 10000}`, by: "artist" });
      status = "shipped";
    }
    if (deliveredAt) {
      timeline.push({ status: "delivered", at: deliveredAt, note: "The buyer confirmed the work arrived", by: "buyer" });
      status = "delivered";
    }
    if (plan.state === "problem") {
      const reportedAt = new Date(Math.min(deliveredAt!.getTime() + 6 * HOUR, now - HOUR));
      problem = {
        reason: "The glass is cracked across the top right corner. The print itself looks fine, but the frame cannot be hung like this.",
        photos: [],
        reportedAt,
        artistReply: null,
        repliedAt: null,
        decision: null,
      };
      timeline.push({ status: "delivered", at: reportedAt, note: "The buyer reported a problem", by: "buyer" });
    }
    if (plan.state === "decided") {
      const reportedAt = new Date(deliveredAt!.getTime() + 20 * HOUR);
      const repliedAt = new Date(reportedAt.getTime() + 5 * HOUR);
      const decidedAt = new Date(repliedAt.getTime() + 26 * HOUR);
      problem = {
        reason: "One corner of the mat is dented and the frame has a small chip on the left side.",
        photos: [],
        reportedAt,
        artistReply: "I am sorry about this. It must have happened in transit. I am happy to refund part of the price so you can have the frame repaired.",
        repliedAt,
        decision: { outcome: "partial", amount: 800, note: "Both sides agree the mat and frame were damaged in transit and the print is fine. A partial refund covers a local repair.", decidedAt },
      };
      timeline.push({ status: "delivered", at: reportedAt, note: "The buyer reported a problem", by: "buyer" });
      timeline.push({ status: "delivered", at: repliedAt, note: `The ${sellerKind(listing.seller)} replied to the problem report`, by: "artist" });
      timeline.push({ status: "delivered", at: decidedAt, note: "Khayal decided: 800 taka refunded. The photos show transit damage to the mat and frame only.", by: "admin" });
      refunds.push({ reference: `RF-${String(id).slice(-8).toUpperCase()}-1`, amount: 800, reason: "problem_partial", at: decidedAt });
      refundedAmount = 800;
    }

    const reviewed = plan.state === "reviewed" && Boolean(plan.rating);
    let reviewAt: Date | null = null;
    if (reviewed) {
      reviewAt = new Date(deliveredAt!.getTime() + 18 * HOUR);
      timeline.push({ status: "reviewed", at: reviewAt, note: "The buyer reviewed the studio", by: "buyer" });
    }

    const shipping = {
      name: buyer.name,
      phone: `01${7 + (index % 3)}${String(parseInt(hash(buyer.name).slice(0, 8), 16)).slice(0, 8).padEnd(8, "4")}`,
      address: buyer.address ?? "House 12, Road 5, Dhanmondi",
      city: buyer.city ?? "Dhaka",
    };

    let edition: string | null = null;
    if (listing.kind === "print" && listing.editionSize) {
      if (status === "refunded") {
        const current = await listings.findOne({ _id: listing._id }, { projection: { stock: 1, editionSize: 1 } });
        edition = current ? `${current.editionSize! - current.stock + 1}/${current.editionSize}` : null;
      } else {
        const after = await listings.findOneAndUpdate(
          { _id: listing._id, stock: { $gt: 0 } },
          [
            { $set: { stock: { $subtract: ["$stock", 1] } } },
            { $set: { status: { $cond: [{ $lte: ["$stock", 0] }, "sold", "$status"] }, isFeatured: { $cond: [{ $lte: ["$stock", 0] }, false, "$isFeatured"] } } },
          ],
          { returnDocument: "after" },
        );
        edition = after ? `${after.editionSize! - after.stock}/${after.editionSize}` : null;
      }
    }

    await orders.insertOne({
      _id: id,
      buyerId: buyer._id,
      sellerId: listing.sellerId,
      listingId: listing._id,
      buyer: { name: buyer.name, email: buyer.email },
      seller: { name: listing.seller.name, businessName: listing.seller.businessName },
      listing: { title: listing.title, image: listing.images[0].thumb ?? listing.images[0].url, kind: listing.kind, edition, editionSize: listing.editionSize, artist: listing.original?.artist ?? null },
      price: listing.price,
      deliveryFee: listing.deliveryFee,
      amount,
      fee,
      sellerEarning: amount - fee,
      status,
      paymentStatus,
      method,
      shippingAddress: shipping,
      holdUntil: null,
      gatewaySessionId: null,
      checkoutUrl: null,
      courier: shippedAt ? courier : null,
      trackingNote: shippedAt ? timeline.find((event) => event.status === "shipped")!.note.split(". ")[1] ?? null : null,
      refundedAmount,
      problem,
      reviewed,
      timeline: timeline.sort((a, b) => a.at.getTime() - b.at.getTime()),
      paidAt,
      shippedAt,
      deliveredAt,
      seed: true,
      createdAt: created,
      updatedAt: timeline.at(-1)!.at,
    });

    const transactionId = method === "stripe" ? `pi_sample_${hash(String(id)).slice(0, 20)}` : `SAMPLE${hash(String(id)).slice(0, 12).toUpperCase()}`;
    await payments.insertOne({
      _id: stableId(`payment:${String(id)}`),
      orderId: id,
      buyerId: buyer._id,
      sellerId: listing.sellerId,
      transactionId,
      gatewayRef: method === "stripe" ? `cs_sample_${hash(`s${String(id)}`).slice(0, 20)}` : `VAL${hash(`v${String(id)}`).slice(0, 10).toUpperCase()}`,
      amount,
      currency: "bdt",
      method,
      status: refundedAmount >= amount ? "refunded" : "paid",
      refunded: refundedAmount,
      refunds,
      gatewayResponse: { sample: true },
      seed: true,
      createdAt: paidAt,
      updatedAt: paidAt,
    });


    if (reviewed && plan.rating) {
      const list = COMMENTS[plan.rating];
      const n = commentUse.get(plan.rating) ?? 0;
      commentUse.set(plan.rating, n + 1);
      await reviews.insertOne({
        _id: stableId(`review:${String(id)}`),
        orderId: id,
        reviewerId: buyer._id,
        reviewer: { name: buyer.name, image: buyer.image ?? null },
        sellerId: listing.sellerId,
        listingId: listing._id,
        listing: { title: listing.title, image: listing.images[0].thumb ?? listing.images[0].url },
        rating: plan.rating,
        comment: list[n % list.length],
        isHidden: Boolean(plan.hidden),
        hiddenReason: plan.hidden ?? null,
        seed: true,
        createdAt: reviewAt!,
      });
    }
    count++;
  }

  return count;
}
