import { z } from "zod";

export const uploadImageSchema = z.object({
  image: z
    .string({ error: "Please choose an image to upload" })
    // a photo from the device, or a public https link that imgbb fetches and keeps its own copy of
    .regex(/^(data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+|https:\/\/\S{8,2000})$/, "Please choose a PNG, JPG, WebP or GIF image, or paste an https link to one")
    .refine((value) => value.length <= 7_000_000, "The image must be smaller than 5 MB"),
});
