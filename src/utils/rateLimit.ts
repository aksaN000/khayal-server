import { AppError } from "../utils/AppError.js";

const buckets = new Map<string, number[]>();

export function rateLimit(key: string, max: number, windowMs: number, message: string) {
  const now = Date.now();
  const recent = (buckets.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= max) throw new AppError(429, message);
  recent.push(now);
  buckets.set(key, recent);
}
