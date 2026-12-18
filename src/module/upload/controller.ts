import type { Request, Response } from "express";
import { rateLimit } from "../../utils/rateLimit.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { uploadService } from "./service.js";

async function uploadImage(req: Request, res: Response) {
  rateLimit(`upload:${req.ip ?? "unknown"}`, 15, 10 * 60 * 1000, "Too many uploads. Please wait a few minutes and try again");
  const url = await uploadService.uploadToImgbb(req.body.image);
  sendResponse(res, { statusCode: 201, message: "Image uploaded", data: { url } });
}

export const uploadController = { uploadImage };
