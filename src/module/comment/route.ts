import { Router } from "express";
import { actAs } from "../../middleware/actAs.js";
import { z } from "zod";
import { validateRequest } from "../../middleware/validateRequest.js";
import { optionalUser, verifyToken } from "../../middleware/verifyToken.js";
import { TARGET_TYPES } from "../../types/index.js";
import { commentController } from "./controller.js";

const router = Router();
const createSchema = z.object({
  targetType: z.enum(TARGET_TYPES),
  targetId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid id"),
  parentId: z.string().regex(/^[a-f\d]{24}$/i).nullable().optional(),
  text: z.string({ error: "Write a comment" }).trim().min(1, "Write a comment").max(1000, "Keep comments under 1000 characters"),
});

router.get("/", optionalUser, commentController.listComments);
router.get("/rule", optionalUser, commentController.rule);
router.post("/", verifyToken, actAs("posts"), validateRequest(createSchema), commentController.addComment);
router.delete("/:id", verifyToken, actAs("posts"), commentController.deleteComment);

export const commentRoutes = router;
