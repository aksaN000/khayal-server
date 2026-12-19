import { z } from "zod";

const name = z.string({ error: "Give the collection a name" }).trim().min(2, "The name must be at least 2 characters").max(60, "Keep the name under 60 characters");
const note = z.string().trim().max(280, "Keep the note under 280 characters");

export const createCollectionSchema = z.object({ name, note: note.default(""), public: z.boolean().default(false) });
export const updateCollectionSchema = z
  .object({ name, note, public: z.boolean() })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to change");
