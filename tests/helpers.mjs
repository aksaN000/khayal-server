import { MongoClient } from "mongodb";
import fs from "node:fs";

export const CLIENT = "http://localhost:3000";
export const API = "http://localhost:5000";
const env = Object.fromEntries(fs.readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
if (!env.DB_NAME || env.DB_NAME === "khayal") throw new Error("Tests only run against a development database. Set DB_NAME in server/.env to something other than the production name.");
// vector search only exists on Atlas, so checks that rank by meaning are skipped on a plain local database
export const vectorSearch = env.MONGODB_URI.startsWith("mongodb+srv");
export const mongo = await new MongoClient(env.MONGODB_URI).connect();
export const db = mongo.db(env.DB_NAME);

let pass = 0, fail = 0;
export const check = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + extra}`); };
export const summary = () => console.log(`\n${pass} passed, ${fail} failed`);

const made = [];
export async function account(email, accountType = "user") {
  made.push(email);
  const body = { name: email.split("@")[0], email, password: "Testpass1", image: "https://example.com/a.png", accountType };
  await fetch(`${CLIENT}/api/auth/sign-up/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: CLIENT }, body: JSON.stringify(body) });
  if (accountType === "seller") await db.collection("user").updateOne({ email }, { $set: { role: "seller", sellerStatus: "pending" } });
  return email;
}
export async function token(email, password = "Testpass1") {
  const r = await fetch(`${CLIENT}/api/auth/sign-in/email`, { method: "POST", headers: { "Content-Type": "application/json", Origin: CLIENT }, body: JSON.stringify({ email, password }) });
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const t = await fetch(`${CLIENT}/api/auth/token`, { headers: { cookie, Origin: CLIENT } });
  return (await t.json()).token;
}
export async function call(method, path, tok, body) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
export async function cleanup(extra = async () => {}) {
  const users = await db.collection("user").find({ email: { $in: made } }).toArray();
  const ids = users.map((u) => u._id);
  await extra(ids);
  await db.collection("session").deleteMany({ userId: { $in: ids } });
  await db.collection("account").deleteMany({ userId: { $in: ids } });
  await db.collection("user").deleteMany({ _id: { $in: ids } });
  await mongo.close();
}
