import { Router } from "express";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { optionalUser, verifyToken } from "../../middleware/verifyToken.js";
import { userController } from "./controller.js";
import { banSchema, updateProfileSchema } from "./validation.js";

const router = Router();

router.get("/me", verifyToken, userController.getMe);
router.patch("/me", verifyToken, validateRequest(updateProfileSchema), userController.updateMe);
router.get("/", verifyToken, verifyAdmin, userController.getUsers);
router.get("/:id/public", optionalUser, userController.getPublicProfile);
router.get("/:id", verifyToken, verifyAdmin, userController.getUser);
router.patch("/:id/ban", verifyToken, verifyAdmin, validateRequest(banSchema), userController.setBan);
router.patch("/:id/promote", verifyToken, verifyAdmin, userController.promoteToSeller);

export const userRoutes = router;
