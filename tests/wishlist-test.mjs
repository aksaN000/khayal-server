import { ObjectId } from "mongodb";
import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";
const tag = Date.now();
try {
  const t = await token(await account(`t.wish.${tag}@example.com`));
  const first = (await call("GET", "/listings?limit=2")).body.data.items;
  check("no token -> 401", (await call("GET", "/wishlist")).status === 401);
  check("bad id -> 400", (await call("POST", "/wishlist/abc", t)).status === 400);
  check("missing listing -> 404", (await call("POST", "/wishlist/0123456789abcdef01234567", t)).status === 404);
  check("save -> 201", (await call("POST", `/wishlist/${first[0]._id}`, t)).status === 201);
  check("save twice stays one", (await call("POST", `/wishlist/${first[0]._id}`, t)).status === 201 && (await call("GET", "/wishlist/ids", t)).body.data.length === 1);
  await call("POST", `/wishlist/${first[1]._id}`, t);
  const list = (await call("GET", "/wishlist", t)).body.data;
  check("list newest first", list.length === 2 && list[0]._id === first[1]._id);
  check("saved works never carry other buyers' holds", list.every((w) => !("holds" in w) && !("rejectionReason" in w)));
  // a saved work that goes back for review drops out until it is on view again
  await db.collection("listings").updateOne({ _id: new ObjectId(first[1]._id) }, { $set: { status: "pending" } });
  const whileHidden = (await call("GET", "/wishlist", t)).body.data;
  await db.collection("listings").updateOne({ _id: new ObjectId(first[1]._id) }, { $set: { status: "approved" } });
  check("a saved work that is not on view is left out", whileHidden.length === 1 && whileHidden[0]._id === first[0]._id);
  check("remove", (await call("DELETE", `/wishlist/${first[0]._id}`, t)).status === 200 && (await call("GET", "/wishlist/ids", t)).body.data.length === 1);
} finally {
  await cleanup();
  summary();
}
