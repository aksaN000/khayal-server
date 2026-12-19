import { Router } from "express";
import { z } from "zod";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { siteController } from "./controller.js";

const router = Router();

router.get("/", siteController.getMode);
router.patch("/", verifyToken, verifyAdmin, validateRequest(z.object({ mode: z.enum(["demo", "live"], { error: "Choose demo or live" }) })), siteController.setMode);

export const siteRoutes = router;
