import { Router } from "express";
import { actAs } from "../../middleware/actAs.js";
import { z } from "zod";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { paymentController } from "./controller.js";

const router = Router();

router.get("/methods", paymentController.methods);
router.post("/stripe/confirm", verifyToken, validateRequest(z.object({ sessionId: z.string().min(10).max(300) })), paymentController.confirmStripe);
router.post("/stripe/webhook", paymentController.stripeWebhook);
router.post("/sslcommerz/success", paymentController.sslczSuccess);
router.post("/sslcommerz/ipn", paymentController.sslczIpn);
router.post("/sslcommerz/fail", paymentController.sslczFail);
router.post("/sslcommerz/cancel", paymentController.sslczFail);
router.get("/mine", verifyToken, actAs("orders", { optional: true }), paymentController.getMine);
router.get("/", verifyToken, verifyAdmin, paymentController.getAll);

export const paymentRoutes = router;
