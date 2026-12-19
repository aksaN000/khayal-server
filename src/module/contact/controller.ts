import type { Request, Response } from "express";
import { AppError } from "../../utils/AppError.js";
import { toObjectId } from "../../utils/objectId.js";
import { rateLimit } from "../../utils/rateLimit.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { contactModel } from "./model.js";
import { realOnly } from "../site/model.js";

async function sendMessage(req: Request, res: Response) {
  rateLimit(`contact:${req.ip ?? "unknown"}`, 5, 60 * 60 * 1000, "You have sent several messages already. Please try again in an hour.");
  await contactModel.create({ ...req.body, status: "new", createdAt: new Date() });
  sendResponse(res, { statusCode: 201, message: "Thank you. Your message has reached the Khayal team." });
}

async function getMessages(req: Request, res: Response) {
  const data = await contactModel.list(await realOnly(), req.query.show !== "all", Number(req.query.page) || 1, 20);
  sendResponse(res, { message: "Messages retrieved", data });
}

async function markRead(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid message id");
  await contactModel.markRead(id);
  sendResponse(res, { message: "Marked as read" });
}

export const contactController = { sendMessage, getMessages, markRead };
