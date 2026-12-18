import { Router } from "express";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { optionalUser, verifyToken } from "../../middleware/verifyToken.js";
import { showController } from "./controller.js";
import { createShowSchema, updateShowSchema } from "./validation.js";

const router = Router();

router.get("/", optionalUser, showController.getShows);
router.get("/:slug", optionalUser, showController.getShow);
router.post("/", verifyToken, verifyAdmin, validateRequest(createShowSchema), showController.createShow);
router.patch("/:id", verifyToken, verifyAdmin, validateRequest(updateShowSchema), showController.updateShow);
router.delete("/:id", verifyToken, verifyAdmin, showController.deleteShow);

export const showRoutes = router;
