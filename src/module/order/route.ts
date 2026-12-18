import { Router } from "express";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifySeller } from "../../middleware/verifySeller.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifyUser } from "../../middleware/verifyUser.js";
import { orderController } from "./controller.js";
import { checkoutSchema, decideSchema, problemSchema, refundSchema, replySchema, shipSchema } from "./validation.js";

const router = Router();

router.get("/jobs/run", orderController.runJobs);
router.post("/checkout", verifyToken, verifyUser, validateRequest(checkoutSchema), orderController.checkout);
router.get("/mine", verifyToken, orderController.getMine);
router.get("/sales", verifyToken, verifySeller, orderController.getSales);
router.get("/", verifyToken, verifyAdmin, orderController.getAll);
router.get("/:id", verifyToken, orderController.getOne);
router.post("/:id/abandon", verifyToken, orderController.abandon);
router.patch("/:id/ship", verifyToken, verifySeller, validateRequest(shipSchema), orderController.ship);
router.patch("/:id/deliver", verifyToken, orderController.deliver);
router.patch("/:id/cancel", verifyToken, orderController.cancel);
router.patch("/:id/refund", verifyToken, verifyAdmin, validateRequest(refundSchema), orderController.refund);
router.post("/:id/problem", verifyToken, validateRequest(problemSchema), orderController.problem);
router.patch("/:id/problem/reply", verifyToken, verifySeller, validateRequest(replySchema), orderController.reply);
router.patch("/:id/problem/decide", verifyToken, verifyAdmin, validateRequest(decideSchema), orderController.decide);

export const orderRoutes = router;
