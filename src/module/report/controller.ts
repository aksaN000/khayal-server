import type { Request, Response } from "express";
import type { Filter } from "mongodb";
import { z } from "zod";
import type { ReportDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { toObjectId } from "../../utils/objectId.js";
import { rateLimit } from "../../utils/rateLimit.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { notificationModel } from "../notification/model.js";
import { userModel } from "../user/model.js";
import { reportModel } from "./model.js";
import { realOnly } from "../site/model.js";
import { settledPage } from "../../utils/paging.js";
import { auditAs } from "../../middleware/audited.js";

const listSchema = z.object({
  status: z.enum(["open", "actioned", "dismissed", "all"]).default("open").catch("open"),
  page: z.coerce.number().int().min(1).default(1).catch(1),
  limit: z.coerce.number().int().min(1).max(50).default(10).catch(10),
});

async function createReport(req: Request, res: Response) {
  rateLimit(`report:${req.user!.id}`, 10, 60 * 60 * 1000, "You have sent several reports already. Our team will look at them soon.");
  const targetId = toObjectId(req.body.targetId)!;
  const me = toObjectId(req.user!.id)!;
  // acting for a studio, the report is the studio's, and a message sent to either may be reported
  const person = toObjectId(req.user!.actingFor?.personId);
  const snapshot = await reportModel.snapshot(req.body.targetType, targetId, person ? [me, person] : [me]);
  if (!snapshot) throw new AppError(404, "This could not be found");
  if (snapshot.authorId?.equals(me)) throw new AppError(400, "You cannot report your own content");
  if (await reportModel.findOpen(me, req.body.targetType, targetId)) {
    sendResponse(res, { message: "You already reported this. Our team will look at it." });
    return;
  }
  await reportModel.insert({
    reporterId: me,
    reporter: { name: req.user!.name },
    targetType: req.body.targetType,
    targetId,
    reason: req.body.reason,
    note: req.body.note ?? "",
    snapshot,
    status: "open",
    action: null,
    resolvedBy: null,
    resolvedAt: null,
    createdAt: new Date(),
  });
  sendResponse(res, { statusCode: 201, message: "Thank you. Our team will look at it, usually within a day." });
}

async function listReports(req: Request, res: Response) {
  const query = listSchema.parse(req.query);
  const filter: Filter<ReportDoc> = { ...(query.status === "all" ? {} : { status: query.status }), ...(await realOnly()) };
  const data = await settledPage(query.page, query.limit, (skip, limit) => reportModel.findMany(filter, skip, limit));
  sendResponse(res, { message: "Reports retrieved", data });
}

// the team log names a reported work by its title and links to it, so the entry makes sense later
function logLabel(report: { targetType: string; snapshot: { text: string; authorName: string | null; writerName?: string | null } }) {
  const who = report.snapshot.writerName ?? report.snapshot.authorName ?? "unknown";
  if (report.targetType === "listing") return `“${report.snapshot.text.split(". ")[0]}”, a work by ${who}`;
  return `${report.targetType} by ${who}`;
}

async function resolveReport(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid report id");
  const report = await reportModel.findById(id);
  if (!report) throw new AppError(404, "Report not found");
  auditAs(res, logLabel(report), report.targetType === "message" ? undefined : report.snapshot.link);
  if (report.status !== "open") throw new AppError(409, "This report was already handled");
  const action = req.body.action as "hide" | "ban" | "dismiss";
  const note = (req.body.note as string | undefined)?.trim() || "It breaks Khayal's community rules";
  const done = { resolvedBy: toObjectId(req.user!.id)!, resolvedAt: new Date() };

  if (action === "dismiss") {
    await reportModel.resolveAll(report.targetType, report.targetId, { ...done, status: "dismissed", action: "dismissed" });
    sendResponse(res, { message: "The report was dismissed" });
    return;
  }
  if (action === "hide") {
    if (report.targetType === "user") throw new AppError(400, "People cannot be hidden. Ban the account instead.");
    if (!(await reportModel.hide(report.targetType, report.targetId, note))) throw new AppError(409, "This is already hidden or no longer exists, so nothing changed");
    // a hidden work reaches the roles that look after works, a hidden post or comment the ones that write them
    if (report.snapshot.authorId) await notificationModel.notify(report.snapshot.authorId, report.targetType === "listing" ? "listing_hidden" : "content_hidden", `Something you shared was hidden after a report: ${note}`, report.snapshot.link);
    await reportModel.resolveAll(report.targetType, report.targetId, { ...done, status: "actioned", action: "hidden" });
    sendResponse(res, { message: "The content is hidden" });
    return;
  }
  // written for a studio by one of its members: the member is banned, not the studio and its team
  const authorId = report.snapshot.writerId ?? report.snapshot.authorId;
  if (!authorId) throw new AppError(400, "There is no account to ban for this report");
  if (authorId.equals(req.user!.id)) throw new AppError(400, "You cannot ban yourself");
  await userModel.setBanned(authorId, true);
  await userModel.clearSampleHidden(authorId);
  await reportModel.resolveAll(report.targetType, report.targetId, { ...done, status: "actioned", action: "banned" });
  sendResponse(res, {
    message: report.snapshot.writerId
      ? `${report.snapshot.writerName ?? "The member"} is banned. ${report.snapshot.authorName ?? "The studio"} and the rest of its team are not.`
      : "The account is banned and its posts, comments and works are hidden",
  });
}

async function restoreReport(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid report id");
  const report = await reportModel.findById(id);
  if (!report || report.action !== "hidden") throw new AppError(409, "Only hidden content can be put back");
  auditAs(res, logLabel(report), report.targetType === "message" ? undefined : report.snapshot.link);
  if (report.targetType === "message") throw new AppError(409, "A withdrawn message cannot come back");
  if (!(await reportModel.unhide(report.targetType, report.targetId))) throw new AppError(409, "It is already back, or no longer exists");
  await reportModel.markRestored(report.targetType, report.targetId);
  if (report.snapshot.authorId) await notificationModel.notify(report.snapshot.authorId, report.targetType === "listing" ? "listing_restored" : "content_restored", "Something of yours that was hidden after a report is back on view.", report.snapshot.link);
  sendResponse(res, { message: "It is back on view" });
}

export const reportController = { createReport, listReports, resolveReport, restoreReport };
