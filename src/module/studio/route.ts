import { Router } from "express";
import { audited } from "../../middleware/audited.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { studioController } from "./controller.js";
import { inviteSchema, memberRoleSchema, profileSchema, roleSchema, roleUpdateSchema, transferSchema } from "./validation.js";

const router = Router();

router.use(verifyToken);
router.get("/mine", studioController.mine);
router.get("/:id/people", verifyAdmin, studioController.peopleForAdmin);
router.post("/:id/owner", verifyAdmin, audited("studio.handOver"), validateRequest(transferSchema), studioController.handOverByAdmin);
router.get("/invites/mine", studioController.myInvites);
router.post("/invites/:inviteId/accept", studioController.accept);
router.post("/invites/:inviteId/decline", studioController.decline);
router.get("/:id", studioController.profile);
router.patch("/:id", validateRequest(profileSchema), studioController.updateProfile);
router.get("/:id/team", studioController.team);
router.post("/:id/roles", validateRequest(roleSchema), studioController.addRole);
router.patch("/:id/roles/:roleId", validateRequest(roleUpdateSchema), studioController.updateRole);
router.delete("/:id/roles/:roleId", studioController.deleteRole);
router.post("/:id/invites", validateRequest(inviteSchema), studioController.invite);
router.delete("/:id/invites/:inviteId", studioController.cancelInvite);
router.patch("/:id/members/:userId", validateRequest(memberRoleSchema), studioController.setRole);
router.delete("/:id/members/:userId", studioController.removeMember);
router.post("/:id/leave", studioController.leave);
router.post("/:id/transfer", validateRequest(transferSchema), studioController.transfer);

export const studioRoutes = router;
