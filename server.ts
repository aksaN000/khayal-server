import "dotenv/config";
import app from "./src/app.js";
import { connectDB } from "./src/config/db.js";

const port = Number(process.env.PORT ?? 5000);

if (process.env.NODE_ENV !== "production" && !process.env.VERCEL) {
  connectDB()
    .then(() => app.listen(port, () => console.log(`Khayal API is running on port ${port}`)))
    .catch((error) => {
      console.error("Could not start the server", error);
      process.exit(1);
    });
}

export default app;
