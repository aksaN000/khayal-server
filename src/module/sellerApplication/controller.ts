import type { Request, Response } from "express";
import type { Filter } from "mongodb";
import type { SellerApplicationDoc } from "../../types/index.js";
import { AppError } from "../../utils/AppError.js";
import { toObjectId } from "../../utils/objectId.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { notificationModel } from "../notification/model.js";
import { applicationModel } from "./model.js";
import { listQuery } from "./validation.js";

async function apply(req: Request, res: Response) {
  const userId = toObjectId(req.user!.id)!;
  if (req.user!.role === "admin") throw new AppError(400, "Admin accounts cannot apply to be artists");
  if (req.user!.role === "seller" && req.user!.sellerStatus === "approved") throw new AppError(409, "You are already a verified artist");
  const latest = await applicationModel.latestFor(userId);
  if (latest?.status === "pending") throw new AppError(409, "Your application is already waiting for review");

  const user = await applicationModel.findUser(userId);
  const data = await applicationModel.create({
    userId,
    applicant: { name: req.user!.name, email: req.user!.email, image: req.user!.image },
    ...req.body,
    portfolioUrl: req.body.portfolioUrl ?? null,
    status: "pending",
    rejectionReason: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: new Date(),
  });
  if (user?.role === "seller") await applicationModel.updateUser(userId, { sellerStatus: "pending" });
  sendResponse(res, { statusCode: 201, message: "Your application was sent. We usually reply within two days.", data });
}

async function getMine(req: Request, res: Response) {
  const data = await applicationModel.latestFor(toObjectId(req.user!.id)!);
  sendResponse(res, { message: "Your latest application", data });
}

async function getApplications(req: Request, res: Response) {
  const query = listQuery.parse(req.query);
  const filter: Filter<SellerApplicationDoc> = query.status ? { status: query.status } : {};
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
  if (approve) {
    await applicationModel.updateUser(application.userId, {
      role: "seller",
      sellerStatus: "approved",
      businessName: application.businessName,
      businessDescription: application.businessDescription,
      bio: user?.bio ?? application.businessDescription,
      portfolioUrl: application.portfolioUrl,
    });
  } else if (user?.role === "seller") {
    await applicationModel.updateUser(application.userId, { sellerStatus: "rejected" });
  }
  await notificationModel.notify(
    application.userId,
    approve ? "application_approved" : "application_rejected",
    approve
      ? `Welcome, ${application.businessName}. Your studio is verified and you can now add works.`
      : `Your artist application needs changes: ${application.rejectionReason ?? "please see the note"}.`,
    approve ? "/dashboard/seller" : "/dashboard/user/become-seller",
  );
  sendResponse(res, { message: approve ? `${application.businessName} is now a verified studio` : "The application was rejected and the applicant was told why", data: application });
}

export const applicationController = { apply, getMine, getApplications, review };
