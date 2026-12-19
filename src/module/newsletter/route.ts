import { Router } from "express";
import { audited } from "../../middleware/audited.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { newsletterController } from "./controller.js";
import { subscribeSchema } from "./validation.js";

const router = Router();

router.post("/", validateRequest(subscribeSchema), newsletterController.subscribe);
router.get("/", verifyToken, verifyAdmin, newsletterController.list);
router.delete("/:id", verifyToken, verifyAdmin, audited("letters.remove"), newsletterController.remove);

export const newsletterRoutes = router;
