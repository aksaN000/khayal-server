import { Router } from "express";
import { actAs } from "../../middleware/actAs.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { optionalUser, verifyToken } from "../../middleware/verifyToken.js";
import { postController } from "./controller.js";
import { createPostSchema, updatePostSchema } from "./validation.js";

const router = Router();

router.get("/kinds", postController.getKinds);
router.get("/feed", optionalUser, postController.getFeed);
router.get("/about/:listingId", optionalUser, postController.getAboutWork);
router.post("/", verifyToken, actAs("posts"), validateRequest(createPostSchema), postController.createPost);
router.get("/:id", optionalUser, postController.getPost);
router.patch("/:id", verifyToken, actAs("posts"), validateRequest(updatePostSchema), postController.updatePost);
router.patch("/:id/pin", verifyToken, actAs("posts"), postController.pinPost);
router.delete("/:id", verifyToken, actAs("posts"), postController.deletePost);

export const postRoutes = router;
