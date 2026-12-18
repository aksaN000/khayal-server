import type { Request, Response } from "express";
import type { Filter } from "mongodb";
import type { ApplicationType, SellerApplicationDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { hasShop, isVerifiedArtist } from "../../utils/artist.js";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { notificationModel } from "../notification/model.js";
import { userModel } from "../user/model.js";
import { applicationModel } from "./model.js";
import { listQuery } from "./validation.js";

async function apply(req: Request, res: Response) {
  const userId = toObjectId(req.user!.id)!;
  if (req.user!.role === "admin") throw new AppError(400, "Admin accounts cannot apply to be artists");
  const user = await applicationModel.findUser(userId);
  if (!user) throw new AppError(404, "Your account was not found");
  const verified = isVerifiedArtist(user);
  const type: ApplicationType = req.body.type;
  if (type === "verify" && verified) throw new AppError(409, "You are already a verified artist");
  if (type === "shop" && hasShop(user)) throw new AppError(409, "Your shop is already open");
  const latest = await applicationModel.latestFor(userId);
  if (latest?.status === "pending") throw new AppError(409, "Your application is already waiting for review");
  if (!verified && (!req.body.nidOrDocument || req.body.authorshipProof.length < 2)) {
    throw new AppError(400, "Add a photo of your ID and at least 2 photos of your work in progress");
  }

  const data = await applicationModel.create({
    userId,
    type,
    applicant: { name: user.name, email: user.email, image: user.image ?? null },
    businessName: type === "shop" && req.body.sellAs === "studio" ? req.body.businessName : null,
    businessDescription: req.body.businessDescription,
    nidOrDocument: req.body.nidOrDocument ?? null,
    authorshipProof: req.body.authorshipProof,
    portfolioUrl: req.body.portfolioUrl ?? null,
    status: "pending",
    rejectionReason: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: new Date(),
  });
  if (type === "shop" && user.role === "seller") await applicationModel.updateUser(userId, { sellerStatus: "pending" });
  if (!user.makesArt) await applicationModel.updateUser(userId, { makesArt: true });
  const when = "We usually reply within two days.";
  sendResponse(res, { statusCode: 201, message: type === "verify" ? `Your verification request was sent. ${when}` : `Your shop application was sent. ${when}`, data });
}

async function getMine(req: Request, res: Response) {
  const data = await applicationModel.latestFor(toObjectId(req.user!.id)!);
  sendResponse(res, { message: "Your latest application", data });
}

async function getApplications(req: Request, res: Response) {
  const query = listQuery.parse(req.query);
  const filter: Filter<SellerApplicationDoc> = { ...(query.status ? { status: query.status } : {}), ...(query.type ? { type: query.type } : {}) };
  const { items, total } = await applicationModel.findMany(filter, (query.page - 1) * query.limit, query.limit);
  sendResponse(res, {
    message: "Applications retrieved",
    data: { items, meta: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) } },
  });
}

async function review(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid application id");
  const approve = req.body.decision === "approve";
  const application = await applicationModel.decide(id, {
    status: approve ? "approved" : "rejected",
    rejectionReason: approve ? null : req.body.reason,
    reviewedBy: toObjectId(req.user!.id),
    reviewedAt: new Date(),
  });
  if (!application) throw new AppError(409, "This application was already reviewed or does not exist");

  const user = await applicationModel.findUser(application.userId);
  const shop = application.type !== "verify";
  const label = shop ? (application.businessName ?? application.applicant.name) : application.applicant.name;
  if (approve) {
    await applicationModel.updateUser(application.userId, {
      artistVerified: true,
      makesArt: true,
      bio: user?.bio ?? application.businessDescription,
      portfolioUrl: application.portfolioUrl ?? user?.portfolioUrl ?? null,
      ...(shop ? { role: "seller" as const, sellerStatus: "approved" as const, businessName: application.businessName, businessDescription: application.businessDescription } : {}),
    });
    const updated = await applicationModel.findUser(application.userId);
    if (updated) {
      if (shop) await userModel.syncSellerSnapshot(updated);
      await userModel.syncCommunity(updated);
    }
  } else if (shop && user?.role === "seller") {
    await applicationModel.updateUser(application.userId, { sellerStatus: "rejected" });
  }
  const message = approve
    ? shop
      ? `Welcome, ${label}. You can now offer your work${application.businessName ? ` as ${application.businessName}` : " under your own name"}.`
      : "You are now a verified artist. The tick shows on your profile and posts."
    : `Your ${shop ? "shop application" : "verification request"} needs changes: ${application.rejectionReason ?? "please see the note"}.`;
  const link = approve ? (shop ? "/dashboard/seller" : `/people/${String(application.userId)}`) : "/dashboard/user/become-seller";
  await notificationModel.notify(application.userId, approve ? "application_approved" : "application_rejected", message, link);
  sendResponse(res, {
    message: approve ? (shop ? `${label} now has an open shop` : `${label} is now a verified artist`) : "The application was rejected and the applicant was told why",
    data: application,
  });
}

export const applicationController = { apply, getMine, getApplications, review };
