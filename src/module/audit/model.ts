import type { Filter, ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";

export type AuditDoc = {
  _id: ObjectId;
  adminId: ObjectId;
  adminName: string;
  action: string;
  targetId: string | null;
  label: string | null;
  link: string | null;
  detail: Record<string, unknown>;
  at: Date;
};

const entries = () => getDB().collection<AuditDoc>("auditLog");

function record(doc: Omit<AuditDoc, "_id">) {
  return entries().insertOne(doc as AuditDoc);
}

async function list(filter: Filter<AuditDoc>, skip: number, limit: number) {
  const [items, total] = await Promise.all([entries().find(filter).sort({ at: -1 }).skip(skip).limit(limit).toArray(), entries().countDocuments(filter)]);
  return { items, total };
}

export const auditModel = { record, list };
