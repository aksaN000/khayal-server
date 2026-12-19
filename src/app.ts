import cors from "cors";
import express from "express";
import { clientOrigins } from "./config/env.js";
import { databaseMiddleware } from "./middleware/databaseMiddleware.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { notFound } from "./middleware/notFound.js";
import { publicCache } from "./middleware/publicCache.js";
import { analyticsRoutes } from "./module/analytics/route.js";
import { appreciationRoutes } from "./module/appreciation/route.js";
import { artistRoutes } from "./module/artist/route.js";
import { categoryRoutes } from "./module/category/route.js";
import { commentRoutes } from "./module/comment/route.js";
import { contactRoutes } from "./module/contact/route.js";
import { newsletterRoutes } from "./module/newsletter/route.js";
import { auditRoutes } from "./module/audit/route.js";
import { followRoutes } from "./module/follow/route.js";
import { listingRoutes } from "./module/listing/route.js";
import { maintenanceRoutes } from "./module/maintenance/route.js";
import { siteRoutes } from "./module/site/route.js";
import { messageRoutes } from "./module/message/route.js";
import { notificationRoutes } from "./module/notification/route.js";
import { orderRoutes } from "./module/order/route.js";
import { paymentRoutes } from "./module/payment/route.js";
import { postRoutes } from "./module/post/route.js";
import { realtimeRoutes } from "./module/realtime/route.js";
import { reportRoutes } from "./module/report/route.js";
import { reviewRoutes } from "./module/review/route.js";
import { rubaiRoutes } from "./module/rubai/route.js";
import { applicationRoutes } from "./module/sellerApplication/route.js";
import { showRoutes } from "./module/show/route.js";
import { studioRoutes } from "./module/studio/route.js";
import { uploadRoutes } from "./module/upload/route.js";
import { userRoutes } from "./module/user/route.js";
import { wishlistRoutes } from "./module/wishlist/route.js";
import { collectionRoutes } from "./module/collection/route.js";

const app = express();
app.set("trust proxy", 1);

app.use(cors({ origin: clientOrigins() }));
app.use(publicCache);
app.use("/uploads", uploadRoutes);
app.use(
  express.json({
    limit: "200kb",
    verify: (req, _res, buffer) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buffer;
    },
  }),
);
app.use(express.urlencoded({ extended: false, limit: "100kb" }));

app.get("/", (_req, res) => {
  res.json({ success: true, message: "Khayal API is running", data: null });
});

app.use(databaseMiddleware);
app.use("/analytics", analyticsRoutes);
app.use("/appreciations", appreciationRoutes);
app.use("/artists", artistRoutes);
app.use("/categories", categoryRoutes);
app.use("/comments", commentRoutes);
app.use("/contact", contactRoutes);
app.use("/newsletter", newsletterRoutes);
app.use("/audit", auditRoutes);
app.use("/follows", followRoutes);
app.use("/listings", listingRoutes);
app.use("/maintenance", maintenanceRoutes);
app.use("/site", siteRoutes);
app.use("/messages", messageRoutes);
app.use("/notifications", notificationRoutes);
app.use("/orders", orderRoutes);
app.use("/payments", paymentRoutes);
app.use("/posts", postRoutes);
app.use("/realtime", realtimeRoutes);
app.use("/reports", reportRoutes);
app.use("/reviews", reviewRoutes);
app.use("/shows", showRoutes);
app.use("/studios", studioRoutes);
app.use("/rubai", rubaiRoutes);
app.use("/seller-applications", applicationRoutes);
app.use("/users", userRoutes);
app.use("/wishlist", wishlistRoutes);
app.use("/collections", collectionRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
