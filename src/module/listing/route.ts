import { Router } from "express";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifySeller } from "../../middleware/verifySeller.js";
import { optionalUser, verifyToken } from "../../middleware/verifyToken.js";
import { listingController } from "./controller.js";
import { createListingSchema, featureListingSchema, reviewListingSchema, updateListingSchema } from "./validation.js";

const router = Router();

router.get("/", listingController.getListings);
router.get("/credits", listingController.getCredits);
router.get("/mine", verifyToken, verifySeller, listingController.getMyListings);
router.get("/admin/all", verifyToken, verifyAdmin, listingController.getAllForAdmin);
router.get("/:id/similar", listingController.getSimilar);
router.get("/:id", optionalUser, listingController.getListing);
router.post("/:id/view", optionalUser, listingController.recordView);
router.post("/", verifyToken, verifySeller, validateRequest(createListingSchema), listingController.createListing);
router.patch("/:id", verifyToken, verifySeller, validateRequest(updateListingSchema), listingController.updateListing);
router.delete("/:id", verifyToken, listingController.deleteListing);
router.patch("/:id/review", verifyToken, verifyAdmin, validateRequest(reviewListingSchema), listingController.reviewListing);
router.patch("/:id/feature", verifyToken, verifyAdmin, validateRequest(featureListingSchema), listingController.featureListing);

export const listingRoutes = router;
