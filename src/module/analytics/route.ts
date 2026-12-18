import { Router } from "express";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifySeller } from "../../middleware/verifySeller.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { analyticsController } from "./controller.js";

const router = Router();

router.get("/admin", verifyToken, verifyAdmin, analyticsController.getAdminOverview);
router.get("/seller", verifyToken, verifySeller, analyticsController.getSellerOverview);
router.get("/me", verifyToken, analyticsController.getMyOverview);
router.get("/badges", verifyToken, analyticsController.getBadges);

export const analyticsRoutes = router;
