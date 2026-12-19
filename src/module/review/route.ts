import { Router } from "express";
import { audited } from "../../middleware/audited.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { verifyUser } from "../../middleware/verifyUser.js";
import { reviewController } from "./controller.js";
import { createReviewSchema, visibilitySchema } from "./validation.js";

const router = Router();

router.get("/recent", reviewController.getRecent);
router.get("/artist/:id", reviewController.getForArtist);
router.get("/mine", verifyToken, reviewController.getMine);
router.get("/", verifyToken, verifyAdmin, reviewController.getAll);
router.post("/", verifyToken, verifyUser, validateRequest(createReviewSchema), reviewController.createReview);
router.patch("/:id/visibility", verifyToken, verifyAdmin, audited("review.visibility"), validateRequest(visibilitySchema), reviewController.setVisibility);
router.delete("/:id", verifyToken, verifyAdmin, audited("review.remove"), reviewController.removeReview);

export const reviewRoutes = router;
