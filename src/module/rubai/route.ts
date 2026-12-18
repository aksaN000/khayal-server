import { Router } from "express";
import { validateRequest } from "../../middleware/validateRequest.js";
import { optionalUser, verifyToken } from "../../middleware/verifyToken.js";
import { verifySeller } from "../../middleware/verifySeller.js";
import { rubaiController } from "./controller.js";
import { chatSchema, describeSchema } from "./validation.js";

const router = Router();

router.post("/chat", optionalUser, validateRequest(chatSchema), rubaiController.ask);
router.post("/describe", verifyToken, verifySeller, validateRequest(describeSchema), rubaiController.describe);
router.post("/alt", verifyToken, validateRequest(describeSchema), rubaiController.altText);

export const rubaiRoutes = router;
