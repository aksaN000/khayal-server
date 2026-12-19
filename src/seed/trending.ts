import "dotenv/config";
import { closeDB, connectDB, getDB } from "../config/db.js";
import { seedWeekViews } from "./views.js";

// Refills the sample week of daily views behind "Trending now" without reseeding.
async function run() {
  await connectDB();
  console.log(`Seeded ${await seedWeekViews(getDB(), Date.now())} days of sample views.`);
  await closeDB();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
