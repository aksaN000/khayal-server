import type { Request, Response } from "express";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { AppError } from "../../utils/AppError.js";
import { notificationModel } from "./model.js";

async function getMine(req: Request, res: Response) {
  const data = await notificationModel.listFor(toObjectId(req.user!.id)!, 20);
  sendResponse(res, { message: "Notifications retrieved", data });
}

async function readAll(req: Request, res: Response) {
  await notificationModel.markRead(toObjectId(req.user!.id)!);
  sendResponse(res, { message: "All notifications marked as read" });
}

async function readOne(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid notification id");
  await notificationModel.markRead(toObjectId(req.user!.id)!, id);
  sendResponse(res, { message: "Notification marked as read" });
}

export const notificationController = { getMine, readAll, readOne };
