import { Router } from "express";
import { verifyToken } from "../../middleware/verifyToken.js";
import { notificationController } from "./controller.js";

const router = Router();

router.get("/", verifyToken, notificationController.getMine);
router.patch("/read-all", verifyToken, notificationController.readAll);
router.patch("/:id/read", verifyToken, notificationController.readOne);

export const notificationRoutes = router;
