import { Router } from "express";
import { actAs } from "../../middleware/actAs.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifySeller } from "../../middleware/verifySeller.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { analyticsController } from "./controller.js";

const router = Router();

router.get("/admin", verifyToken, verifyAdmin, analyticsController.getAdminOverview);
// sales figures belong to roles that handle orders
router.get("/seller", verifyToken, actAs("orders"), verifySeller, analyticsController.getSellerOverview);
router.get("/me", verifyToken, analyticsController.getMyOverview);
router.get("/badges", verifyToken, actAs(null, { optional: true }), analyticsController.getBadges);

export const analyticsRoutes = router;
