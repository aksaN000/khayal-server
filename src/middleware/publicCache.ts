import type { NextFunction, Request, Response } from "express";

// Public reads are cached by the CDN for everyone, so they must be readable from any page: a copy first made by a
// server-side request (with no Origin) would otherwise reach browsers without the CORS header and be blocked.
// Anything sent with a token is private and never cached.
export function publicCache(req: Request, res: Response, next: NextFunction) {
  if (req.method === "GET" && !req.headers.authorization) {
    res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=600");
    res.setHeader("Access-Control-Allow-Origin", "*");
  } else {
    res.setHeader("Cache-Control", "private, no-store");
  }
  res.vary("Authorization");
  next();
}
