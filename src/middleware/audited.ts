import type { NextFunction, Request, Response } from "express";
import { auditModel } from "../module/audit/model.js";
import { toObjectId } from "../utils/objectId.js";

// the parts of a request worth keeping in the log: decisions, reasons and amounts, never whole bodies
const KEPT = ["decision", "reason", "note", "action", "isBanned", "isFeatured", "amount", "outcome", "mode", "featuredFor", "published", "isHidden"];

// Records an admin action once it has succeeded. Handlers may name what they acted on in res.locals.audit.
export const audited = (action: string) => (req: Request, res: Response, next: NextFunction) => {
  res.on("finish", () => {
    const adminId = toObjectId(req.user?.id);
    if (!adminId || res.statusCode >= 400) return;
    const named = (res.locals.audit ?? {}) as { label?: string; link?: string };
    const detail = Object.fromEntries(KEPT.filter((key) => req.body?.[key] !== undefined).map((key) => [key, typeof req.body[key] === "string" ? String(req.body[key]).slice(0, 300) : req.body[key]]));
    auditModel
      .record({ adminId, adminName: req.user!.name, action, targetId: typeof req.params.id === "string" ? req.params.id : null, label: named.label ?? req.body?.title ?? req.body?.name ?? null, link: named.link ?? null, detail, at: new Date() })
      .catch(() => null);
  });
  next();
};

// names what an admin action touched, for the team log
export const auditAs = (res: Response, label: string, link?: string) => {
  res.locals.audit = { label, link };
};
