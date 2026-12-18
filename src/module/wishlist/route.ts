import { Router } from "express";
import { verifyToken } from "../../middleware/verifyToken.js";
import { wishlistController } from "./controller.js";

const router = Router();

router.get("/", verifyToken, wishlistController.getWishlist);
router.get("/ids", verifyToken, wishlistController.getWishlistIds);
router.post("/:listingId", verifyToken, wishlistController.addToWishlist);
router.delete("/:listingId", verifyToken, wishlistController.removeFromWishlist);

export const wishlistRoutes = router;
