import type { Request, Response } from "express";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { analyticsModel } from "./model.js";

async function getAdminOverview(_req: Request, res: Response) {
  const data = await analyticsModel.adminOverview();
  sendResponse(res, { message: "Platform overview", data });
}

async function getSellerOverview(req: Request, res: Response) {
  const data = await analyticsModel.sellerOverview(toObjectId(req.user!.id)!);
  sendResponse(res, { message: "Studio overview", data });
}

export const analyticsController = { getAdminOverview, getSellerOverview };
