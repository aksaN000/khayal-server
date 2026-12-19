import { Router } from "express";
import { actAs } from "../../middleware/actAs.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { optionalUser, verifyToken } from "../../middleware/verifyToken.js";
import { verifySeller } from "../../middleware/verifySeller.js";
import { rubaiController } from "./controller.js";
import { altSchema, chatSchema, describeSchema, photoSchema } from "./validation.js";

const router = Router();

router.post("/chat", optionalUser, validateRequest(chatSchema), rubaiController.ask);
router.post("/describe", verifyToken, actAs("works"), verifySeller, validateRequest(describeSchema), rubaiController.describe);
router.post("/photo", optionalUser, validateRequest(photoSchema), rubaiController.byPhoto);
router.post("/alt", verifyToken, validateRequest(altSchema), rubaiController.altText);

export const rubaiRoutes = router;
