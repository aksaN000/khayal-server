import type { Request, Response } from "express";
import type { ShowDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { slugify } from "../../utils/slugify.js";
import { showModel } from "./model.js";

type ShowState = "upcoming" | "on-view" | "past";

export function stateOf(show: Pick<ShowDoc, "opensAt" | "closesAt">, now = new Date()): ShowState {
  if (show.opensAt > now) return "upcoming";
  if (show.closesAt && show.closesAt < now) return "past";
  return "on-view";
}

async function summary(show: ShowDoc) {
  const works = await showModel.worksFor(show.workIds.slice(0, 4));
  return {
    _id: String(show._id),
    slug: show.slug,
    title: show.title,
    subtitle: show.subtitle,
    curator: show.curator,
    cover: show.cover ?? (works[0] ? { url: works[0].images[0].url, thumb: works[0].images[0].thumb } : null),
    preview: works.slice(0, 4).map((work) => work.images[0]?.thumb ?? work.images[0]?.url),
    count: await showModel.countLive(show.workIds),
    opensAt: show.opensAt,
    closesAt: show.closesAt,
    published: show.published,
    state: stateOf(show),
  };
}

async function getShows(req: Request, res: Response) {
  const admin = req.user?.role === "admin" && req.query.all === "true";
  const rows = await Promise.all((await showModel.list(admin ? {} : { published: true })).map(summary));
  const group = (state: ShowState) => rows.filter((row) => row.state === state);
  sendResponse(res, {
    message: "Shows",
    data: admin ? { items: rows } : { onView: group("on-view"), upcoming: group("upcoming").reverse(), past: group("past") },
  });
}

async function getShow(req: Request, res: Response) {
  const show = await showModel.findBySlug(String(req.params.slug));
  const admin = req.user?.role === "admin";
  if (!show || (!show.published && !admin)) throw new AppError(404, "This show could not be found");
  const works = await showModel.worksFor(show.workIds, admin);
  sendResponse(res, { message: "Show", data: { ...show, state: stateOf(show), works } });
}

async function uniqueSlug(title: string, ignore?: string) {
  const base = slugify(title);
  if (!base) throw new AppError(400, "Use letters or numbers in the title");
  let slug = base;
  for (let n = 2; ; n++) {
    const existing = await showModel.findBySlug(slug);
    if (!existing || String(existing._id) === ignore) return slug;
    slug = `${base}-${n}`;
  }
}

async function createShow(req: Request, res: Response) {
  const now = new Date();
  const data = await showModel.create({
    ...req.body,
    slug: await uniqueSlug(req.body.title),
    workIds: req.body.workIds.map((id: string) => toObjectId(id)!),
    createdAt: now,
    updatedAt: now,
  });
  sendResponse(res, { statusCode: 201, message: data.published ? "The show is published" : "The show is saved as a draft", data });
}

async function updateShow(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid show id");
  const current = await showModel.findById(id);
  if (!current) throw new AppError(404, "This show could not be found");
  const changes: Partial<ShowDoc> = { ...req.body };
  if (req.body.workIds) changes.workIds = req.body.workIds.map((value: string) => toObjectId(value)!);
  if (req.body.title && req.body.title !== current.title) changes.slug = await uniqueSlug(req.body.title, String(id));
  const opens = changes.opensAt ?? current.opensAt;
  const closes = changes.closesAt === undefined ? current.closesAt : changes.closesAt;
  if (closes && closes <= opens) throw new AppError(400, "The show must close after it opens");
  const data = await showModel.update(id, changes);
  sendResponse(res, { message: "The show was saved", data });
}

async function deleteShow(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid show id");
  const result = await showModel.remove(id);
  if (!result.deletedCount) throw new AppError(404, "This show could not be found");
  sendResponse(res, { message: "The show was deleted" });
}

export const showController = { getShows, getShow, createShow, updateShow, deleteShow };
