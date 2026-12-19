import { Router } from "express";
import { actAs } from "../../middleware/actAs.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { optionalUser, verifyToken } from "../../middleware/verifyToken.js";
import { showController } from "./controller.js";
import { createShowSchema, proposalSchema, proposalUpdateSchema, updateShowSchema } from "./validation.js";

const router = Router();
const curator = [verifyToken, actAs("shows")];

router.get("/", optionalUser, showController.getShows);
router.get("/mine", ...curator, showController.myShows);
router.post("/mine", ...curator, validateRequest(proposalSchema), showController.propose);
router.patch("/mine/:id", ...curator, validateRequest(proposalUpdateSchema), showController.editProposal);
router.delete("/mine/:id", ...curator, showController.withdraw);
router.post("/:id/remind", verifyToken, showController.remind);
router.get("/of/:id", showController.showsOf);
router.get("/:slug", optionalUser, actAs("shows", { optional: true }), showController.getShow);
router.post("/", verifyToken, verifyAdmin, validateRequest(createShowSchema), showController.createShow);
router.patch("/:id", verifyToken, verifyAdmin, validateRequest(updateShowSchema), showController.updateShow);
router.delete("/:id", verifyToken, verifyAdmin, showController.deleteShow);

export const showRoutes = router;
