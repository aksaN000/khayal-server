import type { Request, Response } from "express";
import { rateLimit } from "../../utils/rateLimit.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { chat, describeImage, draftListing, findByPhoto } from "./service.js";

async function ask(req: Request, res: Response) {
  rateLimit(`rubai:${req.user?.id ?? req.ip ?? "guest"}`, 20, 10 * 60 * 1000, "You have asked Rubai a lot in the last few minutes. Please wait a little and try again.");
  const data = await chat(req.body.messages.slice(-12), req.body.contextId ?? null);
  sendResponse(res, { message: "Rubai replied", data });
}

async function describe(req: Request, res: Response) {
  rateLimit(`rubai-describe:${req.user!.id}`, 10, 10 * 60 * 1000, "Rubai has drafted several descriptions already. Please wait a few minutes.");
  const data = await draftListing(req.body);
  sendResponse(res, { message: "Draft ready. Please read and edit it before you send the work.", data });
}

async function altText(req: Request, res: Response) {
  rateLimit(`rubai-alt:${req.user!.id}`, 20, 10 * 60 * 1000, "Rubai has described several photos already. Please wait a few minutes.");
  const data = await describeImage(req.body.imageUrl, req.body.language, {});
  sendResponse(res, { message: "Alt text drafted. Please check it describes your photo.", data: { altText: data.altText } });
}

async function byPhoto(req: Request, res: Response) {
  rateLimit(`rubai-photo:${req.user?.id ?? req.ip ?? "guest"}`, 8, 10 * 60 * 1000, "You have searched with several photos already. Please wait a few minutes.");
  const data = await findByPhoto(req.body.image, req.body.palette);
  sendResponse(res, { message: "Works close to your photo", data });
}

export const rubaiController = { ask, describe, altText, byPhoto };
