import { Router } from "express";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { newsletterController } from "./controller.js";
import { subscribeSchema } from "./validation.js";

const router = Router();

router.post("/", validateRequest(subscribeSchema), newsletterController.subscribe);
router.get("/", verifyToken, verifyAdmin, newsletterController.list);
router.delete("/:id", verifyToken, verifyAdmin, newsletterController.remove);

export const newsletterRoutes = router;
