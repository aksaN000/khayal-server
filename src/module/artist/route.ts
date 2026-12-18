import { Router } from "express";
import { artistController } from "./controller.js";

const router = Router();

router.get("/", artistController.getArtists);
router.get("/:id", artistController.getArtist);

export const artistRoutes = router;
