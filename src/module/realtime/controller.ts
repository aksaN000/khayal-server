import type { Request, Response } from "express";
import { AppError } from "../../utils/AppError.js";
import { rateLimit } from "../../utils/rateLimit.js";
import { tokenRequestFor } from "../../utils/realtime.js";
import { sendResponse } from "../../utils/sendResponse.js";

function token(req: Request, res: Response) {
  rateLimit(`realtime-token:${req.user!.id}`, 30, 60 * 60 * 1000, "Too many live connection requests. Please wait a little.");
  const request = tokenRequestFor(req.user!.id);
  if (!request) throw new AppError(503, "Live updates are not set up");
  sendResponse(res, { message: "Live updates token", data: request });
}

export const realtimeController = { token };
