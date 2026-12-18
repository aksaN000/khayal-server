import express, { Router } from "express";
import { validateRequest } from "../../middleware/validateRequest.js";
import { uploadController } from "./controller.js";
import { uploadImageSchema } from "./validation.js";

const router = Router();

router.post("/image", express.json({ limit: "7mb" }), validateRequest(uploadImageSchema), uploadController.uploadImage);

export const uploadRoutes = router;
