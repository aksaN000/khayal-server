import type { Request, Response } from "express";
import { rateLimit } from "../../utils/rateLimit.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { contactModel } from "./model.js";

async function sendMessage(req: Request, res: Response) {
  rateLimit(`contact:${req.ip ?? "unknown"}`, 5, 60 * 60 * 1000, "You have sent several messages already. Please try again in an hour.");
  await contactModel.create({ ...req.body, status: "new", createdAt: new Date() });
  sendResponse(res, { statusCode: 201, message: "Thank you. Your message has reached the Khayal team." });
}

async function getMessages(_req: Request, res: Response) {
  const data = await contactModel.list(100);
  sendResponse(res, { message: "Messages retrieved", data });
}

export const contactController = { sendMessage, getMessages };
