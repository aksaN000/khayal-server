import "dotenv/config";
import cors from "cors";
import express from "express";
import { clientOrigins } from "./config.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import uploadsRouter from "./routes/uploads.js";

const app = express();
app.set("trust proxy", 1);

app.use(cors({ origin: clientOrigins() }));
app.use("/uploads", express.json({ limit: "7mb" }), uploadsRouter);
app.use(express.json({ limit: "200kb" }));

app.get("/", (_req, res) => {
  res.json({ name: "Khayal API", status: "running" });
});

app.use(notFound);
app.use(errorHandler);

if (!process.env.VERCEL) {
  const port = Number(process.env.PORT ?? 5000);
  app.listen(port, () => console.log(`Khayal API running on http://localhost:${port}`));
}

export default app;
