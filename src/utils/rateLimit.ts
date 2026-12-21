import { AppError } from "../utils/AppError.js";

const buckets = new Map<string, number[]>();

export function rateLimit(key: string, max: number, windowMs: number, message: string) {
  const now = Date.now();
  const recent = (buckets.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= max) throw new AppError(429, message);
  recent.push(now);
  buckets.set(key, recent);
}

// true the first time a key is seen within the window, false after; for counting a view once rather than refusing a request
export function firstLook(key: string, windowMs = 30 * 60 * 1000) {
  try {
    rateLimit(key, 1, windowMs, "seen");
    return true;
  } catch {
    return false;
  }
}
