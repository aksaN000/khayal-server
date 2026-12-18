import { Router } from "express";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { messageController } from "./controller.js";
import { sendSchema } from "./validation.js";

const router = Router();

router.use(verifyToken);
router.get("/", messageController.inbox);
router.get("/unread", messageController.unread);
router.get("/with/:userId", messageController.withPerson);
router.post("/with/:userId", validateRequest(sendSchema), messageController.start);
router.get("/:id", messageController.thread);
router.post("/:id", validateRequest(sendSchema), messageController.reply);

export const messageRoutes = router;
