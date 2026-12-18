import { Router } from "express";
import { optionalUser, verifyToken } from "../../middleware/verifyToken.js";
import { followController } from "./controller.js";

const router = Router();

router.get("/mine", verifyToken, followController.mine);
router.get("/suggestions", optionalUser, followController.suggestions);
router.get("/:userId/followers", optionalUser, followController.followers);
router.get("/:userId/following", optionalUser, followController.following);
router.post("/:userId", verifyToken, followController.follow);
router.delete("/:userId", verifyToken, followController.unfollow);

export const followRoutes = router;
