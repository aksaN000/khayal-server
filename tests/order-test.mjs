import { ObjectId } from "mongodb";
import fs from "node:fs";
import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";

const env = Object.fromEntries(fs.readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const tag = Date.now();
const E = { admin: `t.admin.${tag}@example.com`, seller: `t.seller.${tag}@example.com`, b1: `t.b1.${tag}@example.com`, b2: `t.b2.${tag}@example.com`, b3: `t.b3.${tag}@example.com`, b4: `t.b4.${tag}@example.com` };
const address = { name: "Test Buyer", phone: "01712345678", address: "House 12, Road 5, Dhanmondi", city: "Dhaka" };
const jobs = () => fetch("http://localhost:5000/orders/jobs/run", { headers: { Authorization: `Bearer ${env.CRON_SECRET}` } }).then((r) => r.json());
try {
  for (const [k, e] of Object.entries(E)) await account(e, k === "seller" ? "seller" : "user");
  await db.collection("user").updateOne({ email: E.admin }, { $set: { role: "admin" } });
  await db.collection("user").updateOne({ email: E.seller }, { $set: { sellerStatus: "approved", businessName: "Test Studio", city: "Dhaka" } });
  const T = {}; for (const [k, e] of Object.entries(E)) T[k] = await token(e);
  const cat = await db.collection("categories").findOne({ slug: "botanical" });
  const work = (n) => ({ title: `Order test work ${n}`, description: "A small study made only for the order tests.", images: [{ url: "https://aksan000.github.io/khayal-media/art/cma-170892.webp", thumb: "https://aksan000.github.io/khayal-media/art/sm/cma-170892.webp", width: 800, height: 600 }], price: 1000 + n, categoryId: String(cat._id), condition: "new", location: "Dhaka", medium: "Gouache", widthCm: 20, heightCm: 30, deliveryFee: 100 });
  const ids = [];
  for (let n = 0; n < 5; n++) {
    const r = await call("POST", "/listings", T.seller, work(n));
    ids.push(r.body.data._id);
    await call("PATCH", `/listings/${r.body.data._id}/review`, T.admin, { decision: "approve" });
  }
  const [L0, L1, L2, L3, L4] = ids;
  const body = (listingId, extra = {}) => ({ listingId, method: "stripe", shippingAddress: address, ...extra });

  check("no token checkout -> 401", (await call("POST", "/orders/checkout", null, body(L0))).status === 401);
  check("admin cannot buy -> 403", (await call("POST", "/orders/checkout", T.admin, body(L0))).status === 403);
  check("bad phone -> 400", (await call("POST", "/orders/checkout", T.b1, body(L0, { shippingAddress: { ...address, phone: "12345" } }))).status === 400);
  check("artist cannot buy own work -> 400", (await call("POST", "/orders/checkout", T.seller, body(L0))).status === 400);
  const sslcz = await call("POST", "/orders/checkout", T.b1, body(L0, { method: "sslcommerz" }));
  check("SSLCommerz not connected -> 503 with a clear message", sslcz.status === 503 && /card/.test(sslcz.body.message), JSON.stringify(sslcz.body));
  check("failed gateway start releases the hold", (await db.collection("listings").findOne({ _id: ObjectId.createFromHexString(L0) })).holds.length === 0);

  const c1 = await call("POST", "/orders/checkout", T.b1, body(L0));
  check("checkout -> 201 with Stripe URL", c1.status === 201 && c1.body.data.url.startsWith("https://checkout.stripe.com"), JSON.stringify(c1.body).slice(0, 300));
  const o1 = c1.body.data.orderId;
  const order1 = await call("GET", `/orders/${o1}`, T.b1);
  check("order is pending, unpaid, amount = price + delivery, fee 12%", order1.body.data.status === "pending" && order1.body.data.amount === 1100 && order1.body.data.fee === 120 && order1.body.data.sellerEarning === 980, JSON.stringify(order1.body.data).slice(0, 300));
  const again = await call("POST", "/orders/checkout", T.b1, body(L0));
  check("same buyer again reuses the open checkout", again.body.data?.orderId === o1 && again.body.data.url === c1.body.data.url);
  const b2 = await call("POST", "/orders/checkout", T.b2, body(L0));
  check("second buyer is blocked by the hold -> 409", b2.status === 409, JSON.stringify(b2.body));
  check("artist cannot see an unpaid order -> 404", (await call("GET", `/orders/${o1}`, T.seller)).status === 404);
  check("other buyer cannot see the order -> 404", (await call("GET", `/orders/${o1}`, T.b2)).status === 404);
  check("unpaid order not in artist sales", (await call("GET", "/orders/sales", T.seller)).body.data.meta.total === 0);
  check("buyer cannot ship -> 403", (await call("PATCH", `/orders/${o1}/ship`, T.b1, { courier: "Pathao" })).status === 403);
  check("cannot cancel-with-refund an unpaid order -> 409", (await call("PATCH", `/orders/${o1}/cancel`, T.b1)).status === 409);
  check("cannot review an unpaid order -> 409", (await call("POST", "/reviews", T.b1, { orderId: o1, rating: 5, comment: "Lovely work, thank you" })).status === 409);
  check("buyer abandons -> 200", (await call("POST", `/orders/${o1}/abandon`, T.b1)).status === 200);
  const after = await call("GET", `/orders/${o1}`, T.b1);
  check("abandoned order cancelled + failed", after.body.data.status === "cancelled" && after.body.data.paymentStatus === "failed");
  check("abandoned checkout hidden from My Orders by default", !(await call("GET", "/orders/mine", T.b1)).body.data.items.some((o) => o._id === o1));
  const b2again = await call("POST", "/orders/checkout", T.b2, body(L0));
  check("after release the second buyer can check out", b2again.status === 201);

  for (const L of [L1, L2, L3]) await call("POST", "/orders/checkout", T.b3, body(L));
  const fourth = await call("POST", "/orders/checkout", T.b3, body(L4));
  check("4th open checkout -> 429", fourth.status === 429, JSON.stringify(fourth.body));

  await db.collection("orders").updateOne({ _id: ObjectId.createFromHexString(b2again.body.data.orderId) }, { $set: { holdUntil: new Date(Date.now() - 1000) } });
  await db.collection("listings").updateOne({ _id: ObjectId.createFromHexString(L0) }, { $set: { "holds.$[].until": new Date(Date.now() - 1000) } });
  check("cron without secret -> 401", (await fetch("http://localhost:5000/orders/jobs/run")).status === 401);
  const ran = await jobs();
  check("cron expires stale checkouts", ran.data?.expired >= 1, JSON.stringify(ran));
  const expired = await call("GET", `/orders/${b2again.body.data.orderId}`, T.b2);
  check("expired order cancelled with a timeline note", expired.body.data.status === "cancelled" && expired.body.data.timeline.at(-1).note.includes("30 minute"));
  check("expired hold freed the work for others", (await call("POST", "/orders/checkout", T.b1, body(L0))).status === 201);
  const print = await call("POST", "/listings", T.seller, { ...work(9), kind: "print", editionSize: 2, original: null });
  check("print listing gets edition stock", print.status === 201 && print.body.data.editionSize === 2 && print.body.data.stock === 2, JSON.stringify(print.body).slice(0, 200));
  check("print without edition size -> 400", (await call("POST", "/listings", T.seller, { ...work(8), kind: "print" })).status === 400);
  const P = print.body.data._id;
  await call("PATCH", `/listings/${P}/review`, T.admin, { decision: "approve" });
  const p1 = await call("POST", "/orders/checkout", T.b2, body(P));
  const p2 = await call("POST", "/orders/checkout", T.b1, body(P));
  check("two buyers can hold two prints of one edition", p1.status === 201 && p2.status === 201, JSON.stringify([p1.body, p2.body]).slice(0, 300));
  const p3 = await call("POST", "/orders/checkout", T.b4, body(P));
  check("third buyer blocked while both prints are held -> 409", p3.status === 409 && /remaining print/.test(p3.body.message), JSON.stringify(p3.body));
  check("pending order shows edition size, no number yet", (await call("GET", `/orders/${p1.body.data.orderId}`, T.b2)).body.data.listing.editionSize === 2);
  await call("POST", `/orders/${p1.body.data.orderId}/abandon`, T.b2);
  check("abandoning frees one print for the next buyer", (await call("POST", "/orders/checkout", T.b4, body(P))).status === 201);
  check("editing is blocked while prints are in checkout -> 409", (await call("PATCH", `/listings/${P}`, T.seller, { price: 2000 })).status === 409);
  check("admin sees all orders, search by title", (await call("GET", "/orders?search=Order%20test%20work%201", T.admin)).body.data.meta.total >= 1);
  check("non-admin cannot list all orders -> 403", (await call("GET", "/orders", T.b1)).status === 403);
} finally {
  await cleanup(async (ids) => {
    await db.collection("orders").deleteMany({ $or: [{ buyerId: { $in: ids } }, { sellerId: { $in: ids } }] });
    await db.collection("listings").deleteMany({ sellerId: { $in: ids } });
    await db.collection("notifications").deleteMany({ userId: { $in: ids } });
  });
  summary();
}
