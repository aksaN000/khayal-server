import { Router } from "express";
import { maintenanceController } from "./controller.js";

const router = Router();

router.get("/daily", maintenanceController.daily);

export const maintenanceRoutes = router;
