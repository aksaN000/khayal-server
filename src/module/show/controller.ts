import type { Request, Response } from "express";
import type { ObjectId } from "mongodb";
import type { ShowDoc, ShowStatus, UserDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { accessOf, can } from "../../utils/studio.js";
import { slugify } from "../../utils/slugify.js";
import { notificationModel } from "../notification/model.js";
import { userModel } from "../user/model.js";
import { type ShowState, showModel, stateOf, statusOf } from "./model.js";
import { realOnly } from "../site/model.js";

async function summary(show: ShowDoc) {
  const works = await showModel.worksFor(show.workIds.slice(0, 4));
  return {
    _id: String(show._id),
    slug: show.slug,
    title: show.title,
    subtitle: show.subtitle,
    curator: show.curator,
    curatorId: show.curatorId ? String(show.curatorId) : null,
    cover: show.cover ?? (works[0] ? { url: works[0].images[0].url, thumb: works[0].images[0].thumb } : null),
    preview: works.slice(0, 4).map((work) => work.images[0]?.thumb ?? work.images[0]?.url),
    count: await showModel.countLive(show.workIds),
    opensAt: show.opensAt,
    closesAt: show.closesAt,
    published: show.published,
    status: statusOf(show),
    reviewNote: show.reviewNote ?? null,
    format: show.format ?? "online",
    city: show.venue?.city ?? null,
    state: stateOf(show),
  };
}

// Tells everyone who asked to be reminded, once a show has opened. Runs when shows are listed and in the daily job.
export async function sendOpeningReminders(now = new Date()) {
  let sent = 0;
  for (let show = await showModel.claimOpened(now); show; show = await showModel.claimOpened(now)) {
    const people = await showModel.takeReminders(show._id);
    if (people.length) await notificationModel.notifyMany(people, "show_open", `“${show.title}” is open now.`, `/shows/${show.slug}`);
    sent += people.length;
  }
  return sent;
}

async function getShows(req: Request, res: Response) {
  await sendOpeningReminders();
  const admin = req.user?.role === "admin" && req.query.all === "true";
  const rows = await Promise.all((await showModel.list(admin ? await realOnly() : { published: true })).map(summary));
  const group = (state: ShowState) => rows.filter((row) => row.state === state);
  sendResponse(res, {
    message: "Shows",
    data: admin ? { items: rows } : { onView: group("on-view"), upcoming: group("upcoming").reverse(), past: group("past") },
  });
}

// The curator themselves, or someone whose role at the curating studio covers shows.
async function curates(show: ShowDoc, me: ObjectId) {
  if (!show.curatorId) return false;
  if (show.curatorId.equals(me)) return true;
  const studio = await userModel.findById(show.curatorId);
  return studio?.kind === "studio" && can(accessOf(studio, me), "shows");
}

async function getShow(req: Request, res: Response) {
  const show = await showModel.findBySlug(String(req.params.slug));
  const me = toObjectId(req.user?.id);
  const admin = req.user?.role === "admin";
  const mine = Boolean(me && show && (await curates(show, me)));
  if (!show || (!show.published && !admin && !mine)) throw new AppError(404, "This show could not be found");
  const [works, curatorAccount, reminded, reminders] = await Promise.all([
    showModel.worksFor(show.workIds, admin ? "admin" : mine ? show.curatorId : null),
    show.curatorId ? showModel.curatorOf(show.curatorId) : null,
    me ? showModel.reminded(show._id, me) : false,
    showModel.reminderCount(show._id),
  ]);
  sendResponse(res, {
    message: "Show",
    data: {
      ...show,
      status: statusOf(show),
      format: show.format ?? "online",
      venue: show.venue ?? null,
      receptionAt: show.receptionAt ?? null,
      receptionNote: show.receptionNote ?? "",
      state: stateOf(show),
      works,
      curatorAccount: curatorAccount && !curatorAccount.isBanned ? { _id: String(curatorAccount._id), name: curatorAccount.name, image: curatorAccount.image ?? null, kind: curatorAccount.kind ?? "person" } : null,
      reminded,
      reminders,
    },
  });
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

const ids = (values: string[]) => values.map((value) => toObjectId(value)!);

// Where a curator manages their shows: the studio's dashboard, or their own.
const curatorLink = (account: Pick<UserDoc, "kind" | "role">) => (account.kind === "studio" || account.role === "seller" ? "/dashboard/seller/shows" : "/dashboard/user/shows");

async function createShow(req: Request, res: Response) {
  const now = new Date();
  const data = await showModel.create({
    ...req.body,
    slug: await uniqueSlug(req.body.title),
    workIds: ids(req.body.workIds),
    curatorId: null,
    status: req.body.published ? "published" : "draft",
    reviewNote: null,
    remindersSentAt: null,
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
  if (req.body.workIds) changes.workIds = ids(req.body.workIds);
  if (req.body.title && req.body.title !== current.title) changes.slug = await uniqueSlug(req.body.title, String(id));
  // taking down a show an artist or studio curated sends it back to them with a note, so it stays in both lists
  if (req.body.published === false && req.body.status === undefined && current.curatorId && statusOf(current) === "published") {
    changes.status = "rejected";
    changes.reviewNote = req.body.reviewNote ?? "The Khayal team took the show down. Edit it and send it again.";
  }
  if (req.body.published !== undefined && req.body.status === undefined && !changes.status) changes.status = req.body.published ? "published" : "draft";
  if (changes.status) changes.published = changes.status === "published";
  const opens = changes.opensAt ?? current.opensAt;
  const closes = changes.closesAt === undefined ? current.closesAt : changes.closesAt;
  if (closes && closes <= opens) throw new AppError(400, "The show must close after it opens");
  const data = await showModel.update(id, changes);
  const before = statusOf(current);
  if (data && current.curatorId && changes.status && changes.status !== before && (changes.status === "published" || changes.status === "rejected")) {
    const curator = await showModel.curatorOf(current.curatorId);
    if (curator) {
      const accepted = changes.status === "published";
      const note = accepted ? `“${data.title}” is published. Thank you for curating it.` : `“${data.title}” was sent back${data.reviewNote ? `: ${data.reviewNote}` : "."}`;
      await notificationModel.notify(curator._id, accepted ? "show_published" : "show_returned", note, accepted ? `/shows/${data.slug}` : curatorLink(curator));
    }
  }
  sendResponse(res, { message: "The show was saved", data });
}

async function deleteShow(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid show id");
  const current = await showModel.findById(id);
  const result = await showModel.remove(id);
  if (!result.deletedCount || !current) throw new AppError(404, "This show could not be found");
  if (current.curatorId) {
    const curator = await showModel.curatorOf(current.curatorId);
    if (curator) await notificationModel.notify(curator._id, "show_deleted", `The Khayal team removed “${current.title}”.`, curatorLink(curator));
  }
  sendResponse(res, { message: "The show was deleted" });
}

async function remind(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  const show = id ? await showModel.findById(id) : null;
  if (!show || !show.published) throw new AppError(404, "This show could not be found");
  if (stateOf(show) !== "upcoming") throw new AppError(409, "This show is already open");
  const reminded = await showModel.toggleReminder(show._id, toObjectId(req.user!.id)!);
  sendResponse(res, { message: reminded ? "We will tell you when it opens" : "Reminder removed", data: { reminded } });
}

// The account a curator acts as: a studio whose role allows shows, or a verified artist.
async function curatorAccount(req: Request) {
  const account = await userModel.findById(toObjectId(req.user!.id)!);
  if (!account || account.isBanned) throw new AppError(403, "Your account cannot curate shows right now");
  if (account.kind !== "studio" && !account.artistVerified) throw new AppError(403, "Verified artists and studios can curate shows. Get verified from your dashboard first.");
  return account;
}

async function ownShow(req: Request, account: { _id: ObjectId }) {
  const id = toObjectId(req.params.id);
  const show = id ? await showModel.findById(id) : null;
  if (!show || !show.curatorId?.equals(account._id)) throw new AppError(404, "This show could not be found");
  if (statusOf(show) === "published") throw new AppError(409, "This show is published. Write to us from Contact if something needs changing.");
  return show;
}

async function myShows(req: Request, res: Response) {
  const account = await curatorAccount(req);
  const rows = await Promise.all((await showModel.byCurator(account._id)).map(summary));
  sendResponse(res, { message: "Your shows", data: rows });
}

const NOT_HANGABLE = "A show can hang works on public view and your own works. Remove the others and try again.";

async function propose(req: Request, res: Response) {
  const account = await curatorAccount(req);
  const { submit, ...body } = req.body;
  const now = new Date();
  const status: ShowStatus = submit ? "pending" : "draft";
  if (!(await showModel.allHangable(ids(body.workIds), account._id))) throw new AppError(400, NOT_HANGABLE);
  const data = await showModel.create({
    ...body,
    slug: await uniqueSlug(body.title),
    workIds: ids(body.workIds),
    curator: account.name,
    curatorId: account._id,
    published: false,
    status,
    reviewNote: null,
    remindersSentAt: null,
    createdAt: now,
    updatedAt: now,
  });
  sendResponse(res, { statusCode: 201, message: submit ? "Sent to the Khayal team. You will hear back here." : "Saved as a draft", data: await summary(data) });
}

async function editProposal(req: Request, res: Response) {
  const account = await curatorAccount(req);
  const current = await ownShow(req, account);
  const { submit, ...body } = req.body;
  const changes: Partial<ShowDoc> = { ...body, curator: account.name };
  if (body.workIds) {
    changes.workIds = ids(body.workIds);
    if (!(await showModel.allHangable(changes.workIds, account._id))) throw new AppError(400, NOT_HANGABLE);
  }
  if (body.title && body.title !== current.title) changes.slug = await uniqueSlug(body.title, String(current._id));
  if (submit !== undefined) changes.status = submit ? "pending" : "draft";
  if (changes.status === "pending") changes.reviewNote = null;
  const opens = changes.opensAt ?? current.opensAt;
  const closes = changes.closesAt === undefined ? current.closesAt : changes.closesAt;
  if (closes && closes <= opens) throw new AppError(400, "The show must close after it opens");
  const data = await showModel.update(current._id, changes);
  sendResponse(res, { message: changes.status === "pending" ? "Sent to the Khayal team. You will hear back here." : "Saved", data: data ? await summary(data) : null });
}

async function withdraw(req: Request, res: Response) {
  const account = await curatorAccount(req);
  const show = await ownShow(req, account);
  await showModel.remove(show._id);
  sendResponse(res, { message: "The show was deleted" });
}

async function showsOf(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid id");
  sendResponse(res, { message: "Shows", data: await Promise.all((await showModel.involving(id)).map(summary)) });
}

export const showController = { getShows, getShow, createShow, updateShow, deleteShow, remind, myShows, propose, editProposal, withdraw, showsOf };
