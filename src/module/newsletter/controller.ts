import type { Request, Response } from "express";
import { AppError } from "../../utils/AppError.js";
import { escapeRegex } from "../../utils/escapeRegex.js";
import { toObjectId } from "../../utils/objectId.js";
import { rateLimit } from "../../utils/rateLimit.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { realOnly } from "../site/model.js";
import { newsletterModel } from "./model.js";
import { subscriberListSchema } from "./validation.js";
import { settledPage } from "../../utils/paging.js";

async function subscribe(req: Request, res: Response) {
  rateLimit(`newsletter:${req.ip ?? "unknown"}`, 10, 60 * 60 * 1000, "Please try again in a little while.");
  await newsletterModel.subscribe(req.body.email);
  // the same answer for a new or a known address, so the form never tells who is on the list
  sendResponse(res, { statusCode: 201, message: "Thank you. Letters from Khayal will reach you once a month." });
}

async function list(req: Request, res: Response) {
  const query = subscriberListSchema.parse(req.query);
  const filter = { ...(await realOnly()), ...(query.search ? { email: new RegExp(escapeRegex(query.search), "i") } : {}) };
  sendResponse(res, { message: "Subscribers", data: await settledPage(query.page, query.limit, (skip, limit) => newsletterModel.list(filter, skip, limit)) });
}

async function remove(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid subscriber id");
  await newsletterModel.remove(id);
  sendResponse(res, { message: "Removed from the letters list" });
}

export const newsletterController = { subscribe, list, remove };
