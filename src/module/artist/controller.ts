import type { Request, Response } from "express";
import { z } from "zod";
import { AppError } from "../../utils/AppError.js";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { personCard } from "../../utils/artist.js";
import { studioModel } from "../studio/model.js";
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
  const studio = await studioModel.findStudio(id);
  if (!studio) return sendResponse(res, { message: "Artist retrieved", data: { ...data, kind: "person", team: [] } });
  const shown = new Set((studio.roles ?? []).filter((role) => role.showOnPage).map((role) => String(role._id)));
  const members = (studio.members ?? []).filter((m) => studio.ownerId?.equals(m.userId) || (m.roleId && shown.has(String(m.roleId))));
  const people = new Map((await studioModel.people(members.map((m) => m.userId))).filter((p) => !p.isBanned && !p.hidden && (p.showStudios !== false || studio.ownerId?.equals(p._id))).map((p) => [String(p._id), p]));
  const team = members
    .map((m) => {
      const person = people.get(String(m.userId));
      if (!person) return null;
      const owner = Boolean(studio.ownerId?.equals(m.userId));
      return { ...personCard(person), roleName: owner ? "Owner" : (studio.roles?.find((r) => m.roleId?.equals(r._id))?.name ?? null), owner };
    })
    .filter(Boolean);
  sendResponse(res, { message: "Studio retrieved", data: { ...data, kind: "studio", team } });
}

export const artistController = { getArtists, getArtist };
