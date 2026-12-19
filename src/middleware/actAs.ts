import type { NextFunction, Request, Response } from "express";
import { getDB } from "../config/db.js";
import type { StudioPermission, UserDoc } from "../types/index.js";
import { toObjectId } from "../utils/objectId.js";
import { accessOf, can } from "../utils/studio.js";

export function actAs(permission: StudioPermission | null, { optional = false } = {}) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const raw = req.headers["x-act-as"];
    if (!raw || !req.user || req.user.actingFor) return next();
    const studioId = toObjectId(String(raw));
    const studio = studioId ? await getDB().collection<UserDoc>("user").findOne({ _id: studioId, kind: "studio" }) : null;
    const access = studio ? accessOf(studio, req.user.id) : null;
    if (!studio || !can(access, permission) || studio.isBanned) {
      if (optional) return next();
      const message = !studio || !access ? "You are not part of this studio" : studio.isBanned ? "This studio is suspended" : `Your role at ${studio.name} cannot do this`;
      res.status(403).json({ success: false, message, data: null });
      return;
    }
    req.user = {
      id: String(studio._id),
      name: studio.name,
      email: studio.email,
      image: studio.image ?? null,
      role: studio.role ?? "seller",
      sellerStatus: studio.sellerStatus ?? "approved",
      createdAt: studio.createdAt,
      actingFor: { personId: req.user.id, personName: req.user.name, owner: access!.owner, permissions: access!.permissions },
    };
    next();
  };
}
