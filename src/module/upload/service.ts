import { env } from "../../config/env.js";
import { AppError } from "../../utils/AppError.js";

async function uploadToImgbb(dataUrl: string) {
  const key = env.imgbbKey();
  if (!key) throw new AppError(503, "Image uploads are not set up yet");

  const form = new FormData();
  form.append("image", dataUrl.startsWith("https://") ? dataUrl : dataUrl.slice(dataUrl.indexOf(",") + 1));
  const response = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(key)}`, { method: "POST", body: form });
  const body = (await response.json().catch(() => null)) as {
    data?: { url?: string; display_url?: string; width?: string | number; height?: string | number; medium?: { url?: string } };
  } | null;
  const url = body?.data?.display_url ?? body?.data?.url;
  if (!response.ok || !url) {
    throw new AppError(502, dataUrl.startsWith("https://") ? "That link could not be copied. Check that it opens the image itself, not a page around it." : "The image could not be uploaded. Please try again");
  }
  return {
    url,
    thumb: body?.data?.medium?.url ?? url,
    width: Number(body?.data?.width) || undefined,
    height: Number(body?.data?.height) || undefined,
  };
}

export const uploadService = { uploadToImgbb };
