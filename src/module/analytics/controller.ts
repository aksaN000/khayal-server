import type { Request, Response } from "express";
import { messageModel } from "../message/model.js";
import { z } from "zod";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { analyticsModel, RANGES } from "./model.js";

const rangeQuery = z.object({ range: z.enum(Object.keys(RANGES) as [keyof typeof RANGES, ...(keyof typeof RANGES)[]]).default("30d") });

async function getAdminOverview(req: Request, res: Response) {
  const { range } = rangeQuery.parse(req.query);
  const data = await analyticsModel.adminOverview(range);
  sendResponse(res, { message: "Platform overview", data });
}

async function getSellerOverview(req: Request, res: Response) {
  const { range } = rangeQuery.parse(req.query);
  const data = await analyticsModel.sellerOverview(toObjectId(req.user!.id)!, range);
  sendResponse(res, { message: "Studio overview", data });
}

async function getMyOverview(req: Request, res: Response) {
  const data = await analyticsModel.userOverview(toObjectId(req.user!.id)!);
  sendResponse(res, { message: "Your overview", data });
}

async function getBadges(req: Request, res: Response) {
  const role = req.user!.role === "seller" && req.user!.sellerStatus !== "approved" ? "user" : req.user!.role;
  const id = toObjectId(req.user!.id)!;
  const data: Record<string, number | undefined> = { ...(await analyticsModel.badges(role, id)) };
  const acting = req.user!.actingFor;
  // inside a studio, each count shows only to roles that can act on it
  if (acting && !acting.permissions.includes("orders")) delete data["/dashboard/seller/sales"];
  if (acting && !acting.permissions.includes("works")) delete data["/dashboard/seller/listings"];
  if (acting?.permissions.includes("messages")) data["/dashboard/seller/inbox"] = await messageModel.unreadCount(id);
  sendResponse(res, { message: "Menu counts", data });
}

export const analyticsController = { getAdminOverview, getSellerOverview, getMyOverview, getBadges };
