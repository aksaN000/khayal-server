import { Router } from "express";
import { audited } from "../../middleware/audited.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { applicationController } from "./controller.js";
import { applySchema, reviewSchema } from "./validation.js";

const router = Router();

router.post("/", verifyToken, validateRequest(applySchema), applicationController.apply);
router.get("/mine", verifyToken, applicationController.getMine);
router.get("/", verifyToken, verifyAdmin, applicationController.getApplications);
router.patch("/:id/review", verifyToken, verifyAdmin, audited("artist.application"), validateRequest(reviewSchema), applicationController.review);

export const applicationRoutes = router;
