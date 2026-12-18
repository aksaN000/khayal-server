import type { NextFunction, Request, Response } from "express";
import { AuthError, userFromToken } from "../lib/jwt.js";
import type { AuthUser, Role } from "../types.js";

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function bearer(req: Request) {
  const header = req.headers.authorization;
  return header?.startsWith("Bearer ") ? header.slice(7) : null;
}

export async function verifyToken(req: Request, res: Response, next: NextFunction) {
  try {
    req.user = await userFromToken(bearer(req));
    next();
  } catch (error) {
    if (error instanceof AuthError) {
      res.status(error.status).json({ message: error.message });
      return;
    }
    next(error);
  }
}

export async function optionalUser(req: Request, _res: Response, next: NextFunction) {
  const token = bearer(req);
  if (token) {
    try {
      req.user = await userFromToken(token);
    } catch {
      req.user = undefined;
    }
  }
  next();
}

function requireRole(roles: Role[], message: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ message });
      return;
    }
    next();
  };
}

export const verifyAdmin = requireRole(["admin"], "Only admins can do this");
export const verifyUser = requireRole(["user", "seller", "admin"], "Please log in to continue");

export function verifySeller(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== "seller") {
    res.status(403).json({ message: "Only artists with a seller account can do this" });
    return;
  }
  if (req.user.sellerStatus !== "approved") {
    res.status(403).json({ message: "Your seller account is waiting for approval" });
    return;
  }
  next();
}
