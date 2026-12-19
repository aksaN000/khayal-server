import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";

const tag = Date.now();
const email = `t.letters.${tag}@example.com`;
try {
  check("a bad address -> 400", (await call("POST", "/newsletter", null, { email: "not-an-address" })).status === 400);
  check("signing up -> 201", (await call("POST", "/newsletter", null, { email: email.toUpperCase() })).status === 201);
  const again = await call("POST", "/newsletter", null, { email });
  check("signing up again says the same and adds no second row", again.status === 201 && (await db.collection("newsletter").countDocuments({ email })) === 1);
  const admin = await account(`t.lettersadmin.${tag}@example.com`);
  await db.collection("user").updateOne({ email: admin }, { $set: { role: "admin" } });
  const A = await token(admin);
  const U = await token(await account(`t.lettersuser.${tag}@example.com`));
  check("only admins see the list -> 403", (await call("GET", "/newsletter", U)).status === 403);
  const list = (await call("GET", `/newsletter?search=${encodeURIComponent(`letters.${tag}`)}`, A)).body.data;
  check("the admin finds the address, stored in lower case", list.items.length === 1 && list.items[0].email === email);
  check("a page past the end shows the last one", (await call("GET", `/newsletter?search=${encodeURIComponent(`letters.${tag}`)}&page=9`, A)).body.data.meta.page === 1);
  check("the admin removes it", (await call("DELETE", `/newsletter/${list.items[0]._id}`, A)).status === 200 && (await db.collection("newsletter").countDocuments({ email })) === 0);
} finally {
  await db.collection("newsletter").deleteMany({ email });
  await cleanup();
  summary();
}
