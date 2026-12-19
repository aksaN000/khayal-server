import type { Request, Response } from "express";
import { z } from "zod";
import { settledPage } from "../../utils/paging.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { auditModel } from "./model.js";

const listSchema = z.object({
  area: z.string().trim().max(40).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1).catch(1),
  limit: z.coerce.number().int().min(1).max(100).default(25).catch(25),
});

async function list(req: Request, res: Response) {
  const query = listSchema.parse(req.query);
  // an area is the part before the dot: work, person, order, report and so on
  const filter = query.area ? { action: { $regex: `^${query.area.replace(/[^a-z]/g, "")}\\.` } } : {};
  sendResponse(res, { message: "Team log", data: await settledPage(query.page, query.limit, (skip, limit) => auditModel.list(filter, skip, limit)) });
}

export const auditController = { list };
