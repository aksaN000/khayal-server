import type { Request, Response } from "express";
import { z } from "zod";
import { AppError } from "../../utils/AppError.js";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { artistModel } from "./model.js";

const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(48).default(12) });

async function getArtists(req: Request, res: Response) {
  const { limit } = listQuery.parse(req.query);
  const data = await artistModel.listArtists(limit);
  sendResponse(res, { message: "Artists retrieved", data });
}

async function getArtist(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid artist id");
  const data = await artistModel.findArtist(id);
  if (!data) throw new AppError(404, "This artist could not be found");
  sendResponse(res, { message: "Artist retrieved", data });
}

export const artistController = { getArtists, getArtist };
