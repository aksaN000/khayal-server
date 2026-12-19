import { Router } from "express";
import { audited } from "../../middleware/audited.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { optionalUser, verifyToken } from "../../middleware/verifyToken.js";
import { categoryController } from "./controller.js";
import { createCategorySchema, updateCategorySchema } from "./validation.js";

const router = Router();

router.get("/", optionalUser, categoryController.getCategories);
router.get("/:slug", optionalUser, categoryController.getCategory);
router.post("/", verifyToken, verifyAdmin, audited("category.create"), validateRequest(createCategorySchema), categoryController.createCategory);
router.patch("/:id", verifyToken, verifyAdmin, audited("category.edit"), validateRequest(updateCategorySchema), categoryController.updateCategory);
router.delete("/:id", verifyToken, verifyAdmin, audited("category.delete"), categoryController.deleteCategory);

export const categoryRoutes = router;
