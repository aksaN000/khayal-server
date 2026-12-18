import type { NextFunction, Request, Response } from "express";

export function verifyUser(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ success: false, message: "Please log in to continue" });
    return;
  }
  if (req.user.role === "admin") {
    res.status(403).json({ success: false, message: "Admins manage the platform and cannot buy or review" });
    return;
  }
  next();
}
