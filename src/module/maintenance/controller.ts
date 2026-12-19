import type { Request, Response } from "express";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/AppError.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { runProtection } from "../order/service.js";
import { rubaiModel } from "../rubai/model.js";
import { embedListing } from "../rubai/service.js";
import { maintenanceModel } from "./model.js";
import { sendOpeningReminders } from "../show/controller.js";
import { resetDemoAccounts } from "./demoReset.js";
import { isLive } from "../site/model.js";

async function embedMissing(limit: number) {
  let done = 0;
  for (const work of await rubaiModel.needsEmbedding(limit)) {
    const url = work.images[0]?.thumb ?? work.images[0]?.url;
    if (!url) continue;
    try {
      if (await embedListing(work._id, url)) done++;
    } catch (error) {
      console.warn("Daily embed skipped a work:", (error as Error).message.slice(0, 120));
    }
  }
  return done;
}

async function daily(req: Request, res: Response) {
  const secret = env.cronSecret();
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) throw new AppError(401, "Not allowed");
  // sample upkeep only matters while the sample content is showing
  const sample = !(await isLive());
  const shiftedHours = sample ? await maintenanceModel.shiftSampleDates(new Date()) : 0;
  const protection = await runProtection(true);
  const embedded = await embedMissing(5);
  const demoConversations = sample ? await maintenanceModel.resetDemoConversations() : 0;
  const demoAccounts = sample ? await resetDemoAccounts() : null;
  const showReminders = await sendOpeningReminders();
  sendResponse(res, { message: "Daily maintenance finished", data: { shiftedHours, protection, embedded, demoConversations, demoAccounts, showReminders } });
}

export const maintenanceController = { daily };
