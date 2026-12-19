import "dotenv/config";
import { readFileSync } from "node:fs";
import { closeDB, connectDB, getDB } from "../config/db.js";
import type { ListingDoc } from "../types/index.js";
import { coloursOf, type Swatch } from "../utils/colour.js";

// Gives every work whose first image comes from the media library its palette and colour families,
// without reseeding. Works uploaded on the site get theirs from the browser when they are added or edited.
const palettes: Record<string, Swatch[]> = JSON.parse(readFileSync(new URL("./palettes.json", import.meta.url), "utf8"));
const LIBRARY = /\/khayal-media\/art\/((?:community\/)?)(?:sm\/|xl\/)?([^/?]+)\.webp/;

async function run() {
  await connectDB();
  const listings = getDB().collection<ListingDoc>("listings");
  let done = 0;
  for (const work of await listings.find({}, { projection: { images: { $slice: 1 } } }).toArray()) {
    const match = (work.images[0]?.url ?? "").match(LIBRARY);
    const palette = match ? palettes[`${match[1]}${match[2]}`] : undefined;
    if (!palette) continue;
    await listings.updateOne({ _id: work._id }, { $set: { palette, colours: coloursOf(palette) } });
    done++;
  }
  console.log(`Colours set on ${done} works in ${getDB().databaseName}.`);
}

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => closeDB());
