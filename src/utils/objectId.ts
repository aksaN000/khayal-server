import { ObjectId } from "mongodb";

export function toObjectId(id: unknown) {
  if (typeof id !== "string") return null;
  return /^[a-f\d]{24}$/i.test(id) ? new ObjectId(id) : null;
}
