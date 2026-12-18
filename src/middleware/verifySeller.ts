import type { NextFunction, Request, Response } from "express";

export function verifySeller(req: Request, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ success: false, message: "Please log in to continue" });
    return;
  }
  if (req.user.role !== "seller") {
    res.status(403).json({ success: false, message: "Only artists with a seller account can do this" });
    return;
  }
  if (req.user.sellerStatus !== "approved") {
    res.status(403).json({ success: false, message: "Your seller account is waiting for approval" });
    return;
  }
  next();
}
