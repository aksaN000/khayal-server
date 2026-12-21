import { Router } from "express";
import { audited } from "../../middleware/audited.js";
import { actAs } from "../../middleware/actAs.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifySeller } from "../../middleware/verifySeller.js";
import { optionalUser, verifyToken } from "../../middleware/verifyToken.js";
import { listingController } from "./controller.js";
import { createListingSchema, featureListingSchema, reviewListingSchema, updateListingSchema } from "./validation.js";

const router = Router();

router.get("/", listingController.getListings);
router.get("/credits", listingController.getCredits);
router.get("/spectrum", listingController.getSpectrum);
router.get("/facets", listingController.getFacets);
router.get("/week", listingController.getWorkOfTheWeek);
router.get("/trending", listingController.getTrending);
router.get("/mine", verifyToken, actAs("works"), verifySeller, listingController.getMyListings);
router.get("/admin/all", verifyToken, verifyAdmin, listingController.getAllForAdmin);
router.get("/:id/similar", listingController.getSimilar);
router.get("/:id", optionalUser, actAs("works", { optional: true }), listingController.getListing);
router.post("/:id/view", optionalUser, listingController.recordView);
router.post("/", verifyToken, actAs("works"), verifySeller, validateRequest(createListingSchema), listingController.createListing);
router.patch("/:id", verifyToken, actAs("works"), verifySeller, validateRequest(updateListingSchema), listingController.updateListing);
router.delete("/:id", verifyToken, actAs("works"), listingController.deleteListing);
router.patch("/:id/review", verifyToken, verifyAdmin, audited("work.review"), validateRequest(reviewListingSchema), listingController.reviewListing);
router.patch("/:id/week", verifyToken, verifyAdmin, audited("work.week"), listingController.setWorkOfTheWeek);
router.patch("/:id/feature", verifyToken, verifyAdmin, audited("work.feature"), validateRequest(featureListingSchema), listingController.featureListing);

export const listingRoutes = router;
