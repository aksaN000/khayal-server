import type { NextFunction, Request, Response } from "express";

export function publicCache(req: Request, res: Response, next: NextFunction) {
  if (req.method === "GET" && !req.headers.authorization) {
    res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=600");
  } else {
    res.setHeader("Cache-Control", "private, no-store");
  }
  res.setHeader("Vary", "Authorization");
  next();
}
