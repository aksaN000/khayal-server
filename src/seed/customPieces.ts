import { createHash } from "node:crypto";
import { type Db, ObjectId } from "mongodb";
import type { ListingDoc, UserDoc } from "../types/index.js";

const DAY = 24 * 60 * 60 * 1000;
const FEE_RATE = 0.12;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export const customPieceId = (key: string) => new ObjectId(hash(`custom-piece:${key}`).slice(0, 24));

// Two sample custom pieces by Nadia: one finished and collected, one offered and waiting for the demo explorer.
// Sample artists cannot paint, so each picture is a public-domain museum watercolour standing in for the piece, and says so.
const PIECES = [
  {
    key: "mehjabin",
    buyer: "mehjabin.collector@sample.khayal.art",
    title: "My grandmother's house in Bogura",
    story: "Painted for Mehjabin from the one old photo of the tree and her memories of her grandmother's house in Bogura: grey-white walls, a green tin roof and a blue door that was always open, in late afternoon light.",
    standIns: ["aic-89519"],
    price: 8500,
    offeredDaysAgo: 12,
    collected: { paidDaysAgo: 11, shippedDaysAgo: 10, deliveredDaysAgo: 6 },
  },
  {
    key: "nusrat",
    buyer: "demo.user@khayal.art",
    title: "Our balcony garden in Dhanmondi",
    story: "Painted for Nusrat from her description of her family's balcony garden in Dhanmondi: pink bougainvillea over the railing, tulsi and a small lemon tree in the low afternoon sun.",
    standIns: ["cma-122875", "cma-135672", "cma-127079"],
    price: 7500,
    offeredDaysAgo: 3,
    collected: null,
  },
] as const;

const catalogId = (key: string) => new ObjectId(createHash("md5").update(`listing:${key}`).digest("hex").slice(0, 24));

export async function seedCustomPieces(db: Db, now: number) {
  const users = db.collection<UserDoc>("user");
  const listings = db.collection<ListingDoc>("listings");
  const nadia = await users.findOne({ email: "demo.nadia@khayal.art" });
  if (!nadia) return 0;
  const watercolour = await db.collection("categories").findOne({ slug: "watercolour" });
  let made = 0;
  for (const piece of PIECES) {
    const buyer = await users.findOne({ email: piece.buyer });
    if (!buyer || !watercolour) continue;
    const standIn = await listings.findOne({ _id: { $in: piece.standIns.map(catalogId) }, sellerId: { $ne: nadia._id } });
    if (!standIn) continue;
    const id = customPieceId(piece.key);
    const offered = new Date(now - piece.offeredDaysAgo * DAY);
    await Promise.all([listings.deleteOne({ _id: id }), db.collection("orders").deleteMany({ listingId: id }), db.collection("payments").deleteMany({ listingId: id })]);
    await listings.insertOne({
      _id: id,
      title: piece.title,
      description: `${piece.story} (A sample: the picture is ${standIn.original?.artist ?? "a museum artist"}'s "${standIn.original?.title ?? standIn.title}", a public-domain watercolour standing in for the finished piece.)`,
      images: standIn.images,
      price: piece.price,
      deliveryFee: 150,
      categoryId: watercolour._id,
      category: { name: watercolour.name, slug: watercolour.slug },
      condition: "new",
      location: nadia.city ?? "Dhaka",
      kind: "original",
      medium: "Watercolour on cotton paper",
      widthCm: 30,
      heightCm: 40,
      depthCm: null,
      year: offered.getFullYear(),
      framed: false,
      editionSize: null,
      original: null,
      credit: null,
      sellerId: nadia._id,
      seller: { id: nadia._id, name: nadia.name, image: nadia.image ?? null, businessName: null, city: nadia.city ?? null },
      status: piece.collected ? "sold" : "reserved",
      customFor: buyer._id,
      isFeatured: false,
      views: 0,
      rejectionReason: null,
      stock: piece.collected ? 0 : 1,
      holds: [],
      seed: true,
      createdAt: offered,
      updatedAt: offered,
    });

    if (piece.collected) {
      const at = (days: number) => new Date(now - days * DAY);
      const paidAt = at(piece.collected.paidDaysAgo);
      const shippedAt = at(piece.collected.shippedDaysAgo);
      const deliveredAt = at(piece.collected.deliveredDaysAgo);
      const amount = piece.price + 150;
      const fee = Math.round(piece.price * FEE_RATE);
      const orderId = new ObjectId(hash(`custom-order:${piece.key}`).slice(0, 24));
      await db.collection("orders").insertOne({
        _id: orderId,
        buyerId: buyer._id,
        sellerId: nadia._id,
        listingId: id,
        buyer: { name: buyer.name, email: buyer.email },
        seller: { name: nadia.name, businessName: null },
        listing: { title: piece.title, image: standIn.images[0].thumb ?? standIn.images[0].url, kind: "original", edition: null, editionSize: null, artist: null },
        price: piece.price,
        deliveryFee: 150,
        amount,
        fee,
        sellerEarning: amount - fee,
        status: "delivered",
        paymentStatus: "paid",
        method: "stripe",
        shippingAddress: { name: buyer.name, phone: "01711000000", address: buyer.address ?? "House 12, Road 5, Dhanmondi", city: buyer.city ?? "Dhaka" },
        holdUntil: null,
        gatewaySessionId: null,
        checkoutUrl: null,
        courier: "Pathao",
        trackingNote: null,
        refundedAmount: 0,
        problem: null,
        reviewed: false,
        timeline: [
          { status: "pending", at: new Date(paidAt.getTime() - 4 * 60 * 1000), note: "Checkout started. The work is held for 30 minutes.", by: "buyer" },
          { status: "confirmed", at: paidAt, note: `Paid ${amount.toLocaleString("en-IN")} taka by card (Stripe)`, by: "buyer" },
          { status: "shipped", at: shippedAt, note: "Shipped with Pathao", by: "artist" },
          { status: "delivered", at: deliveredAt, note: "The buyer confirmed the work arrived", by: "buyer" },
        ],
        paidAt,
        shippedAt,
        deliveredAt,
        seed: true,
        createdAt: new Date(paidAt.getTime() - 4 * 60 * 1000),
        updatedAt: deliveredAt,
      });
      await db.collection("payments").insertOne({
        _id: new ObjectId(hash(`custom-payment:${piece.key}`).slice(0, 24)),
        orderId,
        buyerId: buyer._id,
        sellerId: nadia._id,
        listingId: id,
        transactionId: `pi_sample_${hash(piece.key).slice(0, 20)}`,
        gatewayRef: `cs_sample_${hash(`s${piece.key}`).slice(0, 20)}`,
        amount,
        currency: "bdt",
        method: "stripe",
        status: "paid",
        refunded: 0,
        refunds: [],
        gatewayResponse: { sample: true },
        seed: true,
        createdAt: paidAt,
        updatedAt: paidAt,
      });
    }
    made++;
  }
  return made;
}
