import { Router } from "express";
import { audited } from "../../middleware/audited.js";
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
router.post("/", verifyToken, verifyAdmin, audited("show.create"), validateRequest(createShowSchema), showController.createShow);
router.patch("/:id", verifyToken, verifyAdmin, audited("show.edit"), validateRequest(updateShowSchema), showController.updateShow);
router.delete("/:id", verifyToken, verifyAdmin, audited("show.delete"), showController.deleteShow);

export const showRoutes = router;
