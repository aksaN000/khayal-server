import type { Request, Response } from "express";
import { env } from "../../config/env.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { siteMode } from "./model.js";
import { applySiteMode } from "./service.js";

async function getMode(_req: Request, res: Response) {
  // never cached on the way, so a switch reaches the site straight away
  res.setHeader("Cache-Control", "no-store");
  // test payments follow the Stripe key itself, so the site never claims test mode with live keys or the reverse
  sendResponse(res, { message: "Site mode", data: { mode: await siteMode(true), testPayments: !env.stripeKey().startsWith("sk_live_") } });
}

async function setMode(req: Request, res: Response) {
  const result = await applySiteMode(req.body.mode);
  sendResponse(res, {
    message: result.mode === "live" ? `Khayal is live. ${result.accounts} sample accounts and their content are hidden.` : `Demo is back. ${result.accounts} sample accounts are showing again.`,
    data: result,
  });
}

export const siteController = { getMode, setMode };
