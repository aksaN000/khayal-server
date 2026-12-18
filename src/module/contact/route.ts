import { Router } from "express";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { contactController } from "./controller.js";
import { contactSchema } from "./validation.js";

const router = Router();

router.post("/", validateRequest(contactSchema), contactController.sendMessage);
router.get("/", verifyToken, verifyAdmin, contactController.getMessages);
router.patch("/:id/read", verifyToken, verifyAdmin, contactController.markRead);

export const contactRoutes = router;
