import { Router } from "express";
import { actAs } from "../../middleware/actAs.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { messageController } from "./controller.js";
import { sendSchema } from "./validation.js";

const router = Router();

router.use(verifyToken);
router.get("/unread", messageController.unread);
router.get("/", actAs("messages"), messageController.inbox);
router.get("/with/:userId", actAs("messages"), messageController.withPerson);
router.post("/with/:userId", actAs("messages"), validateRequest(sendSchema), messageController.start);
router.get("/:id", actAs("messages"), messageController.thread);
router.post("/:id", actAs("messages"), validateRequest(sendSchema), messageController.reply);

export const messageRoutes = router;
