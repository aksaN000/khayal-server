import { z } from "zod";

export const uploadImageSchema = z.object({
  image: z
    .string({ error: "Please choose an image to upload" })
    .regex(/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/, "Please choose a PNG, JPG, WebP or GIF image")
    .refine((value) => value.length <= 7_000_000, "The image must be smaller than 5 MB"),
});
