import { Router } from "express";
import { verifyToken } from "../../middleware/verifyToken.js";
import { realtimeController } from "./controller.js";

const router = Router();

router.get("/token", verifyToken, realtimeController.token);

export const realtimeRoutes = router;
