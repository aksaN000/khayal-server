import "dotenv/config";
import { closeDB, connectDB } from "../config/db.js";
import { rubaiModel } from "../module/rubai/model.js";
import { embedListing } from "../module/rubai/service.js";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  await connectDB();
  console.log("Vector index:", await rubaiModel.ensureVectorIndex());
  let done = 0;
  let failed = 0;
  for (;;) {
    const batch = await rubaiModel.needsEmbedding(20);
    if (batch.length === 0) break;
    let progressed = false;
    for (const work of batch) {
      const image = work.images[0];
      const url = image?.thumb ?? image?.url;
      if (!url) continue;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          if (await embedListing(work._id, url)) {
            done++;
            progressed = true;
          }
          break;
        } catch (error) {
          const status = (error as { status?: number }).status;
          if (status === 429 && attempt < 3) {
            await wait(15_000 * (attempt + 1));
            continue;
          }
          failed++;
          console.warn(`Could not embed "${work.title}": ${(error as Error).message.slice(0, 120)}`);
          break;
        }
      }
      await wait(250);
    }
    console.log(`Embedded ${done} works so far`);
    if (!progressed) break;
  }
  console.log(`Done: ${done} embedded, ${failed} failed. Vector index: ${await rubaiModel.ensureVectorIndex()}`);
}

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => closeDB());
