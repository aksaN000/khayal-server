import type { Request, Response } from "express";
import type { Filter } from "mongodb";
import type { ApplicationType, SellerApplicationDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { hasShop, isVerifiedArtist, makesArt } from "../../utils/artist.js";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { notificationModel } from "../notification/model.js";
import { studioModel } from "../studio/model.js";
import { userModel } from "../user/model.js";
import { applicationModel } from "./model.js";
import { listQuery } from "./validation.js";
import { realOnly } from "../site/model.js";
import { settledPage } from "../../utils/paging.js";
import { auditAs } from "../../middleware/audited.js";

async function apply(req: Request, res: Response) {
  const userId = toObjectId(req.user!.id)!;
  if (req.user!.role === "admin") throw new AppError(400, "Admin accounts cannot apply to be artists");
  const user = await applicationModel.findUser(userId);
  if (!user) throw new AppError(404, "Your account was not found");
  const verified = isVerifiedArtist(user);
  const type: ApplicationType = req.body.type;
  if (type === "verify" && verified) throw new AppError(409, "You are already a verified artist");
  const studio = type === "shop" && req.body.sellAs === "studio";
  if (!studio && !makesArt(user)) throw new AppError(403, "Switch on \"I make art\" in your profile first. Verification and selling under your own name are for artists; anyone can open a studio from Dashboard > Studios.");
  if (type === "shop" && !studio && hasShop(user)) throw new AppError(409, "You already offer work under your own name");
  const latest = await applicationModel.latestFor(userId, type, studio);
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
  if (type === "shop" && !studio && user.role === "seller") await applicationModel.updateUser(userId, { sellerStatus: "pending" });
  if (!studio && !user.makesArt) await applicationModel.updateUser(userId, { makesArt: true });
  const when = "We usually reply within two days.";
  sendResponse(res, { statusCode: 201, message: type === "verify" ? `Your verification request was sent. ${when}` : studio ? `Your application to open ${req.body.businessName} was sent. ${when}` : `Your shop application was sent. ${when}`, data });
}

async function getMine(req: Request, res: Response) {
  const data = await applicationModel.latestFor(toObjectId(req.user!.id)!);
  sendResponse(res, { message: "Your latest application", data });
}

async function getApplications(req: Request, res: Response) {
  const query = listQuery.parse(req.query);
  const filter: Filter<SellerApplicationDoc> = { ...(query.status ? { status: query.status } : {}), ...(query.type ? { type: query.type } : {}), ...(await realOnly()) };
  const data = await settledPage(query.page, query.limit, (skip, limit) => applicationModel.findMany(filter, skip, limit));
  sendResponse(res, { message: "Applications retrieved", data });
}

async function review(req: Request, res: Response) {
  const id = toObjectId(req.params.id);
  if (!id) throw new AppError(400, "Invalid application id");
  const approve = req.body.decision === "approve";
  // the ID photo is only needed for the decision, so it does not stay on the application
  const application = await applicationModel.decide(id, {
    nidOrDocument: null,
    idChecked: true,
    status: approve ? "approved" : "rejected",
    rejectionReason: approve ? null : req.body.reason,
    reviewedBy: toObjectId(req.user!.id),
    reviewedAt: new Date(),
  });
  if (!application) throw new AppError(409, "This application was already reviewed or does not exist");
  auditAs(res, application.applicant.name, `/people/${String(application.userId)}`);

  const user = await applicationModel.findUser(application.userId);
  const shop = application.type !== "verify";
  const opensStudio = shop && Boolean(application.businessName);
  let studioId: string | null = null;
  const label = shop ? (application.businessName ?? application.applicant.name) : application.applicant.name;
  if (approve) {
    // a studio can be opened by someone who does not make art themselves, so only the artist paths give the tick
    await applicationModel.updateUser(application.userId, {
      ...(opensStudio ? {} : { artistVerified: true, makesArt: true }),
      bio: user?.bio ?? application.businessDescription,
      portfolioUrl: application.portfolioUrl ?? user?.portfolioUrl ?? null,
      ...(shop && !opensStudio ? { role: "seller" as const, sellerStatus: "approved" as const, businessDescription: application.businessDescription } : {}),
    });
    if (opensStudio) {
      const created = await studioModel.create(application.userId, { name: application.businessName!, description: application.businessDescription, city: user?.city ?? null });
      studioId = String(created._id);
    }
    const updated = await applicationModel.findUser(application.userId);
    if (updated) {
      if (shop && !opensStudio) await userModel.syncSellerSnapshot(updated);
      await userModel.syncCommunity(updated);
    }
  } else if (shop && !opensStudio && user?.role === "seller") {
    await applicationModel.updateUser(application.userId, { sellerStatus: "rejected" });
  }
  const message = approve
    ? shop
      ? `Welcome, ${label}. You can now offer your work${application.businessName ? ` as ${application.businessName}` : " under your own name"}.`
      : "You are now a verified artist. The tick shows on your profile and posts."
    : `Your ${shop ? "shop application" : "verification request"} needs changes: ${application.rejectionReason ?? "please see the note"}.`;
  const link = approve ? (studioId ? `/dashboard/studio/${studioId}` : shop ? "/dashboard/seller" : `/people/${String(application.userId)}`) : "/dashboard/user/become-seller";
  await notificationModel.notify(application.userId, approve ? "application_approved" : "application_rejected", message, link);
  sendResponse(res, {
    message: approve ? (shop ? `${label} now has an open shop` : `${label} is now a verified artist`) : "The application was rejected and the applicant was told why",
    data: application,
  });
}

export const applicationController = { apply, getMine, getApplications, review };
