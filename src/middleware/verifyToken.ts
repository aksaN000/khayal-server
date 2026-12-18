import type { NextFunction, Request, Response } from "express";
import type { AuthUser } from "../types/index.js";
import { AuthError, userFromToken } from "../utils/jwt.js";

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
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
}

export async function optionalUser(req: Request, _res: Response, next: NextFunction) {
  const token = bearer(req);
  if (token) {
    req.user = await userFromToken(token).catch(() => undefined);
  }
  next();
}
