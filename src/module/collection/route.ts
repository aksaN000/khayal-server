import { Router } from "express";
import { validateRequest } from "../../middleware/validateRequest.js";
import { optionalUser, verifyToken } from "../../middleware/verifyToken.js";
import { collectionController } from "./controller.js";
import { createCollectionSchema, updateCollectionSchema } from "./validation.js";

const router = Router();

router.get("/mine", verifyToken, collectionController.mine);
router.get("/of/:userId", optionalUser, collectionController.ofPerson);
router.post("/", verifyToken, validateRequest(createCollectionSchema), collectionController.create);
router.get("/:id", optionalUser, collectionController.getOne);
router.patch("/:id", verifyToken, validateRequest(updateCollectionSchema), collectionController.update);
router.delete("/:id", verifyToken, collectionController.remove);
router.put("/:id/works/:listingId", verifyToken, collectionController.addWork);
router.delete("/:id/works/:listingId", verifyToken, collectionController.removeWork);

export const collectionRoutes = router;
