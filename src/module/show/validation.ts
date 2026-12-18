import { z } from "zod";

const id = z.string().regex(/^[a-f\d]{24}$/i, "Choose works from the collection");

const fields = {
  title: z.string({ error: "Give the show a title" }).trim().min(3, "The title must be at least 3 characters").max(80, "Keep the title under 80 characters"),
  subtitle: z.string().trim().max(140, "Keep the subtitle under 140 characters"),
  statement: z.string({ error: "Write a short statement" }).trim().min(40, "Write at least 40 characters about the show").max(3000, "Keep the statement under 3000 characters"),
  curator: z.string().trim().min(2, "Name the curator").max(60),
  cover: z.object({ url: z.url("Add a valid cover image"), thumb: z.url().optional() }).nullable(),
  workIds: z.array(id).min(2, "A show needs at least 2 works").max(40, "Keep a show to 40 works or fewer"),
  opensAt: z.coerce.date({ error: "Choose an opening date" }),
  closesAt: z.coerce.date().nullable(),
  published: z.boolean(),
};

const datesInOrder = (value: { opensAt?: Date; closesAt?: Date | null }) => !value.opensAt || !value.closesAt || value.closesAt > value.opensAt;

export const createShowSchema = z
  .object({
    ...fields,
    subtitle: fields.subtitle.default(""),
    curator: fields.curator.default("Khayal"),
    cover: fields.cover.default(null),
    closesAt: fields.closesAt.default(null),
    published: fields.published.default(false),
  })
  .refine(datesInOrder, { message: "The show must close after it opens", path: ["closesAt"] });

export const updateShowSchema = z
  .object(fields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to update")
  .refine(datesInOrder, { message: "The show must close after it opens", path: ["closesAt"] });
