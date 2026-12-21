import type { Request, Response } from "express";
import { z } from "zod";
import { TARGET_TYPES } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { blockedBetween } from "../../utils/privacy.js";
import { toObjectId } from "../../utils/objectId.js";
import { rateLimit } from "../../utils/rateLimit.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { notificationModel } from "../notification/model.js";
import { appreciationModel, targetInfo } from "./model.js";

const mineSchema = z.object({ targetType: z.enum(TARGET_TYPES), ids: z.string().max(2000) });

async function toggle(req: Request, res: Response) {
  rateLimit(`appreciate:${req.user!.id}`, 120, 10 * 60 * 1000, "Please slow down a little.");
  const targetId = toObjectId(req.body.targetId)!;
  const target = await targetInfo(req.body.targetType, targetId);
  if (!target) throw new AppError(404, "This could not be found");
  const me = toObjectId(req.user!.id)!;
  // the same rule as comments: people who blocked each other do not reach each other's work
  if (!target.ownerId.equals(me) && (await blockedBetween(me, target.ownerId))) throw new AppError(403, "You cannot appreciate this");
  const result = await appreciationModel.toggle(me, req.body.targetType, targetId);
  if (result.appreciated && !target.ownerId.equals(me)) {
    await notificationModel.notify(target.ownerId, "appreciation", `${req.user!.name} appreciated "${target.title}".`, target.link, req.user!.actingFor?.personId ?? req.user!.id);
  }
  sendResponse(res, { message: result.appreciated ? "Appreciated" : "Appreciation removed", data: result });
}

async function mine(req: Request, res: Response) {
  const query = mineSchema.parse(req.query);
  const ids = query.ids.split(",").map((id) => toObjectId(id.trim())).filter((id) => id !== null).slice(0, 60);
  sendResponse(res, { message: "Your appreciations", data: await appreciationModel.mine(toObjectId(req.user!.id)!, query.targetType, ids) });
}

export const appreciationController = { toggle, mine };
