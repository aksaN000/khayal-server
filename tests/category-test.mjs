import { account, call, check, cleanup, db, summary, token } from "./helpers.mjs";



const tag = Date.now();

const emails = { admin: `t.admin.${tag}@example.com`, seller: `t.seller.${tag}@example.com`, seller2: `t.seller2.${tag}@example.com` };

const name = `Shola Craft ${tag}`;

try {

  await account(emails.admin); await account(emails.seller, "seller"); await account(emails.seller2, "seller");

  await db.collection("user").updateOne({ email: emails.admin }, { $set: { role: "admin" } });

  await db.collection("user").updateMany({ email: { $in: [emails.seller, emails.seller2] } }, { $set: { sellerStatus: "approved", businessName: "Test Studio", city: "Dhaka" } });

  const T = { admin: await token(emails.admin), seller: await token(emails.seller), seller2: await token(emails.seller2) };

  const botanical = await db.collection("categories").findOne({ slug: "botanical" });

  const work = { title: "Shola pith flowers", description: "Hand carved shola pith flowers mounted on handmade paper.", images: [{ url: "https://example.com/w.jpg", thumb: "https://example.com/w-sm.jpg", width: 800, height: 600 }], price: 4000, condition: "new", location: "Dhaka", medium: "Shola pith", widthCm: 30, heightCm: 40 };



  check("neither category nor suggestion -> 400", (await call("POST", "/listings", T.seller, work)).status === 400);

  check("both category and suggestion -> 400", (await call("POST", "/listings", T.seller, { ...work, categoryId: String(botanical._id), newCategory: "Anything" })).status === 400);

  check("bad characters in suggestion -> 400", (await call("POST", "/listings", T.seller, { ...work, newCategory: "<script>" })).status === 400);



  const same = await call("POST", "/listings", T.seller, { ...work, newCategory: "  BOTANICALS " });

  check("suggestion matching an existing category reuses it", same.status === 201 && same.body.data.categoryId === String(botanical._id) && !same.body.data.categoryPending, JSON.stringify(same.body).slice(0, 200));



  const c1 = await call("POST", "/listings", T.seller, { ...work, newCategory: name.toLowerCase() });

  check("new suggestion -> 201 with pending category", c1.status === 201 && c1.body.data.categoryPending === true && c1.body.data.category.name.startsWith("Shola craft"), JSON.stringify(c1.body).slice(0, 200));

  const catId = c1.body.data.categoryId;

  const cat = await db.collection("categories").findOne({ slug: c1.body.data.category.slug });

  check("suggested category is hidden and remembers the artist", cat && cat.isActive === false && String(cat.suggestedBy) && cat.image === "https://example.com/w-sm.jpg");

  check("hidden from public categories", !(await call("GET", "/categories")).body.data.some((c) => c._id === catId));

  check("admin sees it as suggested", (await call("GET", "/categories?all=true", T.admin)).body.data.some((c) => c._id === catId && c.suggested === true));

  check("public category page -> 404", (await call("GET", `/categories/${cat.slug}`)).status === 404);



  const c2 = await call("POST", "/listings", T.seller2, { ...work, newCategory: name.replace("Craft", "craft ").toUpperCase() });

  check("second artist with same name joins the same suggestion", c2.body.data?.categoryId === catId && c2.body.data.categoryPending === true, JSON.stringify(c2.body).slice(0, 200));

  check("picking a suggested category by id is allowed", (await call("PATCH", `/listings/${c2.body.data._id}`, T.seller2, { categoryId: catId })).status === 200);



  const approve = await call("PATCH", `/listings/${c1.body.data._id}/review`, T.admin, { decision: "approve" });

  check("approving the work -> 200", approve.status === 200);

  check("approval makes the category public", (await db.collection("categories").findOne({ _id: cat._id })).isActive === true);

  check("pending tag cleared on every work in it", (await db.collection("listings").countDocuments({ categoryId: cat._id, categoryPending: true })) === 0);

  check("now in public categories with 1 work", (await call("GET", "/categories")).body.data.some((c) => c._id === catId && c.availableCount === 1));



  await db.collection("categories").updateOne({ _id: cat._id }, { $set: { description: "Kept description" } });
  const rename = await call("PATCH", `/categories/${catId}`, T.admin, { name: `Shola Pith ${tag}` });
  const renamed = await db.collection("categories").findOne({ _id: cat._id });
  check("rename keeps the description and visibility", renamed.description === "Kept description" && renamed.isActive === true);

  check("admin rename -> 200", rename.status === 200);

  check("rename updates the name on its works", (await db.collection("listings").countDocuments({ categoryId: cat._id, "category.name": `Shola Pith ${tag}` })) === 2);



  await db.collection("categories").updateOne({ _id: botanical._id }, { $set: { isActive: false } });

  const closed = await call("POST", "/listings", T.seller, { ...work, categoryId: String(botanical._id) });

  check("closed admin category -> 400", closed.status === 400, JSON.stringify(closed.body));

  const closedByName = await call("POST", "/listings", T.seller, { ...work, newCategory: "Botanical" });

  check("closed category by name -> 400", closedByName.status === 400 && /closed/.test(closedByName.body.message));

  await db.collection("categories").updateOne({ _id: botanical._id }, { $set: { isActive: true } });

} finally {

  await cleanup(async (ids) => {

    await db.collection("listings").deleteMany({ sellerId: { $in: ids } });

    await db.collection("categories").deleteMany({ suggestedBy: { $in: ids } });

    await db.collection("categories").updateOne({ slug: "botanical" }, { $set: { isActive: true } });

  });

  summary();

}

