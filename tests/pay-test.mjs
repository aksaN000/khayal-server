import { createRequire } from "node:module";
import { ObjectId } from "mongodb";
import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");

const tag = Date.now();
const E = { admin: `t.admin.${tag}@example.com`, seller: `t.seller.${tag}@example.com`, buyer: `t.buyer.${tag}@example.com` };
const address = { name: "Test Buyer", phone: "01712345678", address: "House 12, Road 5, Dhanmondi", city: "Dhaka" };

async function payOnStripe(url) {
  const browser = await chromium.launch({ channel: "msedge" });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(url, { waitUntil: "networkidle" });
  const field = async (selector) => {
    for (let i = 0; i < 60; i++) {
      for (const frame of page.frames()) {
        const loc = frame.locator(selector);
        if (await loc.count().catch(() => 0)) return loc.first();
      }
      await page.waitForTimeout(500);
    }
    throw new Error(`Stripe field ${selector} not found`);
  };
  await (await field("#payment-numberInput")).fill("4242424242424242");
  await (await field("#payment-expiryInput")).fill("12 / 34");
  await (await field("#payment-cvcInput")).fill("123");
  await (await field("#payment-nameInput")).fill("Test Buyer");
  await (await field('[data-testid="payment-form-submit-button"]')).click();
  await page.waitForURL(/localhost:3000\/checkout\/success/, { timeout: 90000 });
  const final = page.url();
  await browser.close();
  return new URL(final).searchParams.get("session_id");
}

try {
  for (const [k, e] of Object.entries(E)) await account(e, k === "seller" ? "seller" : "user");
  await db.collection("user").updateOne({ email: E.admin }, { $set: { role: "admin" } });
  await db.collection("user").updateOne({ email: E.seller }, { $set: { sellerStatus: "approved", businessName: "Test Studio", city: "Dhaka" } });
  const T = {}; for (const [k, e] of Object.entries(E)) T[k] = await token(e);
  const cat = await db.collection("categories").findOne({ slug: "botanical" });
  const make = async (n) => {
    const r = await call("POST", "/listings", T.seller, { title: `Pay test work ${n}`, description: "A small study made only for the payment tests.", images: [{ url: "https://aksan000.github.io/khayal-media/art/cma-170892.webp", thumb: "https://aksan000.github.io/khayal-media/art/sm/cma-170892.webp", width: 800, height: 600 }], price: 2000, categoryId: String(cat._id), condition: "new", location: "Dhaka", medium: "Gouache", widthCm: 20, heightCm: 30, deliveryFee: 150 });
    await call("PATCH", `/listings/${r.body.data._id}/review`, T.admin, { decision: "approve" });
    return r.body.data._id;
  };
  const L1 = await make(1), L2 = await make(2);

  const c1 = await call("POST", "/orders/checkout", T.buyer, { listingId: L1, method: "stripe", shippingAddress: address });
  const o1 = c1.body.data.orderId;
  const sessionId = await payOnStripe(c1.body.data.url);
  check("Stripe redirected back with a session id", Boolean(sessionId));
  const conf = await call("POST", "/payments/stripe/confirm", T.buyer, { sessionId });
  check("server verified payment with Stripe -> paid", conf.body.data?.paid === true && conf.body.data.order.paymentStatus === "paid" && conf.body.data.order.status === "confirmed", JSON.stringify(conf.body).slice(0, 300));
  await call("POST", "/payments/stripe/confirm", T.buyer, { sessionId });
  check("confirming twice records one payment", (await db.collection("payments").countDocuments({ orderId: new ObjectId(o1) })) === 1);
  check("other user cannot confirm this session -> 404", (await call("POST", "/payments/stripe/confirm", T.seller, { sessionId })).status === 404);
  check("work is now sold", (await db.collection("listings").findOne({ _id: new ObjectId(L1) })).status === "sold");
  check("sold work cannot be bought -> 409", (await call("POST", "/orders/checkout", T.admin.length ? T.buyer : T.buyer, { listingId: L1, method: "stripe", shippingAddress: address })).status === 409);
  check("artist sees it in sales", (await call("GET", "/orders/sales", T.seller)).body.data.items.some((o) => o._id === o1));
  check("artist got a new-order notification", (await call("GET", "/notifications", T.seller)).body.data.items.some((n) => n.type === "order_new"));
  const pr = await call("POST", "/listings", T.seller, { title: "Pay test print", description: "A small print edition made only for the payment tests.", images: [{ url: "https://aksan000.github.io/khayal-media/art/cma-170892.webp", thumb: "https://aksan000.github.io/khayal-media/art/sm/cma-170892.webp", width: 800, height: 600 }], price: 1500, categoryId: String(cat._id), condition: "new", location: "Dhaka", medium: "Giclée print", widthCm: 20, heightCm: 30, deliveryFee: 120, kind: "print", editionSize: 3 });
  await call("PATCH", `/listings/${pr.body.data._id}/review`, T.admin, { decision: "approve" });
  const cp = await call("POST", "/orders/checkout", T.buyer, { listingId: pr.body.data._id, method: "stripe", shippingAddress: address });
  const sp = await payOnStripe(cp.body.data.url);
  const pc = await call("POST", "/payments/stripe/confirm", T.buyer, { sessionId: sp });
  check("paid print gets its number", pc.body.data?.order?.listing?.edition === "1/3", JSON.stringify(pc.body.data?.order?.listing));
  const printDoc = await db.collection("listings").findOne({ _id: new ObjectId(pr.body.data._id) });
  check("edition stays on offer with one fewer print", printDoc.status === "approved" && printDoc.stock === 2 && printDoc.holds.length === 0);
  check("payment visible to admin transactions", (await call("GET", `/payments?search=${o1.slice(-8)}`, T.admin)).body.data.items.length === 1);
  check("buyer cannot deliver before shipping -> 409", (await call("PATCH", `/orders/${o1}/deliver`, T.buyer)).status === 409);
  check("ship without courier -> 400", (await call("PATCH", `/orders/${o1}/ship`, T.seller, {})).status === 400);
  check("shipping needs a photo of the packed parcel -> 400", (await call("PATCH", `/orders/${o1}/ship`, T.seller, { courier: "Pathao", trackingNote: "Tracking PT-1234" })).status === 400);
  const shippedNow = await call("PATCH", `/orders/${o1}/ship`, T.seller, { courier: "Pathao", trackingNote: "Tracking PT-1234", parcelPhotos: ["https://i.ibb.co/abc/parcel.jpg"] });
  check("artist ships -> shipped, with the parcel photo", shippedNow.body.data?.status === "shipped" && shippedNow.body.data.parcelPhotos?.length === 1);
  check("buyer cannot cancel after shipping -> 409", (await call("PATCH", `/orders/${o1}/cancel`, T.buyer)).status === 409);
  check("problem before delivery -> 409", (await call("POST", `/orders/${o1}/problem`, T.buyer, { reason: "The glass arrived cracked in one corner.", photos: ["https://example.com/p.jpg"] })).status === 409);
  check("buyer confirms delivery", (await call("PATCH", `/orders/${o1}/deliver`, T.buyer)).body.data?.status === "delivered");
  check("review rating 6 -> 400", (await call("POST", "/reviews", T.buyer, { orderId: o1, rating: 6, comment: "Lovely work, thank you" })).status === 400);
  check("seller cannot review own sale -> 404", (await call("POST", "/reviews", T.seller, { orderId: o1, rating: 5, comment: "Lovely work, thank you" })).status === 404);
  check("buyer reviews -> 201", (await call("POST", "/reviews", T.buyer, { orderId: o1, rating: 4, comment: "Beautiful print, carefully packed." })).status === 201);
  check("second review -> 409", (await call("POST", "/reviews", T.buyer, { orderId: o1, rating: 5, comment: "Writing again to test" })).status === 409);
  const sellerId = (await db.collection("user").findOne({ email: E.seller }))._id;
  const pub = await call("GET", `/reviews/artist/${sellerId}`);
  check("review public on artist with summary", pub.body.data.summary.count === 1 && pub.body.data.summary.average === 4);
  check("problem without photo -> 400", (await call("POST", `/orders/${o1}/problem`, T.buyer, { reason: "The glass arrived cracked in one corner.", photos: [] })).status === 400);
  check("buyer reports a problem", (await call("POST", `/orders/${o1}/problem`, T.buyer, { reason: "The glass arrived cracked in one corner.", photos: ["https://example.com/p.jpg"] })).status === 200);
  check("second problem report -> 409", (await call("POST", `/orders/${o1}/problem`, T.buyer, { reason: "Another complaint about the frame.", photos: ["https://example.com/p.jpg"] })).status === 409);
  check("artist replies", (await call("PATCH", `/orders/${o1}/problem/reply`, T.seller, { reply: "So sorry. I can send new glass, or accept a partial refund." })).status === 200);
  check("partial without amount -> 400", (await call("PATCH", `/orders/${o1}/problem/decide`, T.admin, { outcome: "partial", note: "Glass damaged in transit, frame fine." })).status === 400);
  const dec = await call("PATCH", `/orders/${o1}/problem/decide`, T.admin, { outcome: "partial", amount: 500, note: "Glass damaged in transit, frame fine." });
  check("admin partial refund through Stripe", dec.body.data?.refundedAmount === 500 && dec.body.data.paymentStatus === "paid", JSON.stringify(dec.body).slice(0, 300));
  const pay1 = await db.collection("payments").findOne({ orderId: new ObjectId(o1) });
  check("refund recorded with a unique reference", pay1.refunded === 500 && pay1.refunds.length === 1 && pay1.refunds[0].reference.startsWith("RF-"));
  check("deciding again -> 409", (await call("PATCH", `/orders/${o1}/problem/decide`, T.admin, { outcome: "none", note: "Trying to decide twice here." })).status === 409);

  const c2 = await call("POST", "/orders/checkout", T.buyer, { listingId: L2, method: "stripe", shippingAddress: address });
  const s2 = await payOnStripe(c2.body.data.url);
  await call("POST", "/payments/stripe/confirm", T.buyer, { sessionId: s2 });
  const cancel = await call("PATCH", `/orders/${c2.body.data.orderId}/cancel`, T.buyer);
  check("buyer cancels before shipping -> refunded in full", cancel.body.data?.status === "refunded" && cancel.body.data.paymentStatus === "refunded" && cancel.body.data.refundedAmount === 2150, JSON.stringify(cancel.body).slice(0, 300));
  check("cancelled work is available again", (await db.collection("listings").findOne({ _id: new ObjectId(L2) })).status === "approved");
  check("cancel twice -> 409", (await call("PATCH", `/orders/${c2.body.data.orderId}/cancel`, T.buyer)).status === 409);
  const mine = await call("GET", "/payments/mine", T.buyer);
  check("buyer payment history has all three payments", mine.body.data.meta.total === 3);
} finally {
  await cleanup(async (ids) => {
    const orders = await db.collection("orders").find({ buyerId: { $in: ids } }).toArray();
    await db.collection("payments").deleteMany({ orderId: { $in: orders.map((o) => o._id) } });
    await db.collection("reviews").deleteMany({ reviewerId: { $in: ids } });
    await db.collection("orders").deleteMany({ $or: [{ buyerId: { $in: ids } }, { sellerId: { $in: ids } }] });
    await db.collection("listings").deleteMany({ sellerId: { $in: ids } });
    await db.collection("notifications").deleteMany({ userId: { $in: ids } });
  });
  summary();
}
