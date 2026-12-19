import { Router } from "express";
import { actAs } from "../../middleware/actAs.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { messageController } from "./controller.js";
import { editSchema, offerSchema, reactSchema, sendSchema, stateSchema } from "./validation.js";

const router = Router();

router.use(verifyToken);
router.get("/unread", messageController.unread);
router.get("/", actAs("messages"), messageController.inbox);
router.get("/with/:userId", actAs("messages"), messageController.withPerson);
router.post("/with/:userId", actAs("messages"), validateRequest(sendSchema), messageController.start);
router.get("/:id", actAs("messages"), messageController.thread);
router.post("/:id", actAs("messages"), validateRequest(sendSchema), messageController.reply);
router.post("/:id/typing", actAs("messages"), messageController.typing);
router.post("/:id/offer", actAs("messages"), validateRequest(offerSchema), messageController.offerPiece);
router.patch("/:id/state", actAs("messages"), validateRequest(stateSchema), messageController.setConversation);
router.patch("/:id/messages/:seq", actAs("messages"), validateRequest(editSchema), messageController.editMessage);
router.delete("/:id/messages/:seq", actAs("messages"), messageController.unsendMessage);
router.put("/:id/messages/:seq/reaction", actAs("messages"), validateRequest(reactSchema), messageController.reactMessage);

export const messageRoutes = router;
