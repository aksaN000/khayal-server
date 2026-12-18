import { Router } from "express";
import { z } from "zod";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { TARGET_TYPES } from "../../types/index.js";
import { appreciationController } from "./controller.js";

const router = Router();
const toggleSchema = z.object({ targetType: z.enum(TARGET_TYPES), targetId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid id") });

router.get("/mine", verifyToken, appreciationController.mine);
router.post("/toggle", verifyToken, validateRequest(toggleSchema), appreciationController.toggle);

export const appreciationRoutes = router;
