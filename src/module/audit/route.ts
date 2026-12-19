import { Router } from "express";
import { verifyAdmin } from "../../middleware/verifyAdmin.js";
import { verifyToken } from "../../middleware/verifyToken.js";
import { auditController } from "./controller.js";

const router = Router();

router.get("/", verifyToken, verifyAdmin, auditController.list);

export const auditRoutes = router;
