import { Router } from "express";
import { audited } from "../../middleware/audited.js";
import { z } from "zod";
import { actAs } from "../../middleware/actAs.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { REPORT_REASONS, REPORT_TARGETS } from "../../types/index.js";
import { reportController } from "./controller.js";

const router = Router();
const createSchema = z.object({
  targetType: z.enum(REPORT_TARGETS),
  targetId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid id"),
  reason: z.enum(REPORT_REASONS, { error: "Choose a reason" }),
  note: z.string().trim().max(500, "Keep the note under 500 characters").optional(),
});
const resolveSchema = z.object({ action: z.enum(["hide", "ban", "dismiss"], { error: "Choose an action" }), note: z.string().trim().max(300).optional() });

router.post("/", verifyToken, actAs("messages", { optional: true }), validateRequest(createSchema), reportController.createReport);
router.get("/", verifyToken, verifyAdmin, reportController.listReports);
router.patch("/:id", verifyToken, verifyAdmin, audited("report.resolve"), validateRequest(resolveSchema), reportController.resolveReport);
router.patch("/:id/restore", verifyToken, verifyAdmin, audited("report.restore"), reportController.restoreReport);

export const reportRoutes = router;
