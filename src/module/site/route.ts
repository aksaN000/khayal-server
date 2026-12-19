import { Router } from "express";
import { audited } from "../../middleware/audited.js";
import { z } from "zod";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { siteController } from "./controller.js";

const router = Router();

router.get("/", siteController.getMode);
router.patch("/", verifyToken, verifyAdmin, audited("site.mode"), validateRequest(z.object({ mode: z.enum(["demo", "live"], { error: "Choose demo or live" }) })), siteController.setMode);

router.patch("/featured", verifyToken, verifyAdmin, audited("site.featured"), validateRequest(z.object({ featuredFor: z.enum(["always", "week"], { error: "Choose always or week" }) })), siteController.setFeatured);

export const siteRoutes = router;
