import { Router } from "express";
import { validateRequest } from "../../middleware/validateRequest.js";
import { optionalUser, verifyToken } from "../../middleware/verifyToken.js";
import { postController } from "./controller.js";
import { createPostSchema, updatePostSchema } from "./validation.js";

const router = Router();

router.get("/kinds", postController.getKinds);
router.get("/feed", optionalUser, postController.getFeed);
router.post("/", verifyToken, validateRequest(createPostSchema), postController.createPost);
router.get("/:id", optionalUser, postController.getPost);
router.patch("/:id", verifyToken, validateRequest(updatePostSchema), postController.updatePost);
router.patch("/:id/pin", verifyToken, postController.pinPost);
router.delete("/:id", verifyToken, postController.deletePost);

export const postRoutes = router;
