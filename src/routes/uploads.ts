import { Router } from "express";
import { z } from "zod";
import { HttpError } from "../middleware/errors.js";

const router = Router();

const WINDOW_MS = 10 * 60 * 1000;
const MAX_UPLOADS = 15;
const hits = new Map<string, number[]>();

function rateLimit(key: string) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_UPLOADS) throw new HttpError(429, "Too many uploads. Please wait a few minutes and try again");
  recent.push(now);
  hits.set(key, recent);
}

const uploadSchema = z.object({
  image: z
    .string()
    .regex(/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/, "Please choose a PNG, JPG, WebP or GIF image")
    .refine((value) => value.length <= 7_000_000, "The image must be smaller than 5 MB"),
});

router.post("/image", async (req, res) => {
  rateLimit(req.ip ?? "unknown");
  const { image } = uploadSchema.parse(req.body);
  const key = process.env.IMGBB_API_KEY;
  if (!key) throw new HttpError(503, "Image uploads are not set up yet");

  const form = new FormData();
  form.append("image", image.slice(image.indexOf(",") + 1));
  const response = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(key)}`, { method: "POST", body: form });
  const body = (await response.json().catch(() => null)) as { data?: { url?: string; display_url?: string } } | null;
  const url = body?.data?.display_url ?? body?.data?.url;
  if (!response.ok || !url) throw new HttpError(502, "The image could not be uploaded. Please try again");
  res.status(201).json({ url });
});

export default router;
