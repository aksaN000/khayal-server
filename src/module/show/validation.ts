import { z } from "zod";
import { SHOW_STATUSES } from "../../types/index.js";

const id = z.string().regex(/^[a-f\d]{24}$/i, "Choose works from the collection");

const venue = z.object({
  name: z.string({ error: "Name the venue" }).trim().min(2, "Name the venue").max(80, "Keep the venue name under 80 characters"),
  address: z.string({ error: "Add the address" }).trim().min(5, "Add the address").max(200, "Keep the address under 200 characters"),
  city: z.string({ error: "Add the city" }).trim().min(2, "Add the city").max(40),
  mapUrl: z.url("Add a valid map link").nullable().default(null),
});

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
  format: z.enum(["online", "in-person"]),
  venue: venue.nullable(),
  receptionAt: z.coerce.date().nullable(),
  receptionNote: z.string().trim().max(200, "Keep the reception note under 200 characters"),
};

type Dates = { opensAt?: Date; closesAt?: Date | null; format?: string; venue?: unknown; receptionAt?: Date | null };
const datesInOrder = (value: Dates) => !value.opensAt || !value.closesAt || value.closesAt > value.opensAt;
const venueWhenInPerson = (value: Dates) => value.format !== "in-person" || Boolean(value.venue);
const receptionInRange = (value: Dates) => !value.receptionAt || !value.closesAt || value.receptionAt <= value.closesAt;

const rules = <T extends z.ZodType<Dates>>(schema: T) =>
  schema
    .refine(datesInOrder, { message: "The show must close after it opens", path: ["closesAt"] })
    .refine(venueWhenInPerson, { message: "Add where the show is hung", path: ["venue"] })
    .refine(receptionInRange, { message: "The reception must be before the show closes", path: ["receptionAt"] });

const defaults = {
  subtitle: fields.subtitle.default(""),
  cover: fields.cover.default(null),
  closesAt: fields.closesAt.default(null),
  format: fields.format.default("online"),
  venue: fields.venue.default(null),
  receptionAt: fields.receptionAt.default(null),
  receptionNote: fields.receptionNote.default(""),
};

export const createShowSchema = rules(
  z.object({ ...fields, ...defaults, curator: fields.curator.default("Khayal"), published: fields.published.default(false) }),
);

export const updateShowSchema = rules(
  z
    .object({ ...fields, status: z.enum(SHOW_STATUSES), reviewNote: z.string().trim().max(500).nullable() })
    .partial()
    .refine((value) => Object.keys(value).length > 0, "Nothing to update"),
);

// Curators (verified artists and studios) propose shows; the Khayal team reviews them.
const proposalFields = z.object(fields).omit({ curator: true, published: true }).shape;

export const proposalSchema = rules(z.object({ ...proposalFields, ...defaults, submit: z.boolean().default(false) }));

export const proposalUpdateSchema = rules(
  z
    .object({ ...proposalFields, submit: z.boolean() })
    .partial()
    .refine((value) => Object.keys(value).length > 0, "Nothing to update"),
);
