import { Router } from "express";
import { actAs } from "../../middleware/actAs.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { optionalUser, verifyToken } from "../../middleware/verifyToken.js";
import { userController } from "./controller.js";
import { banSchema, settingsSchema, updateProfileSchema } from "./validation.js";

const router = Router();

router.get("/me", verifyToken, userController.getMe);
router.patch("/me", verifyToken, validateRequest(updateProfileSchema), userController.updateMe);
router.patch("/me/settings", verifyToken, validateRequest(settingsSchema), userController.updateSettings);
router.get("/me/blocked", verifyToken, userController.getBlocked);
router.get("/me/export", verifyToken, userController.exportMine);
router.get("/", verifyToken, verifyAdmin, userController.getUsers);
router.get("/directory", optionalUser, userController.getDirectory);
router.get("/:id/public", optionalUser, userController.getPublicProfile);
router.post("/:id/erase", userController.erase);
router.post("/:id/block", verifyToken, actAs("messages", { optional: true }), userController.block);
router.delete("/:id/block", verifyToken, actAs("messages", { optional: true }), userController.unblock);
router.get("/:id", verifyToken, verifyAdmin, userController.getUser);
router.patch("/:id/ban", verifyToken, verifyAdmin, validateRequest(banSchema), userController.setBan);
router.patch("/:id/promote", verifyToken, verifyAdmin, userController.promoteToSeller);

export const userRoutes = router;
