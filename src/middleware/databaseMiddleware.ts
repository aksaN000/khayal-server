import type { NextFunction, Request, Response } from "express";
import { connectDB } from "../config/db.js";

export async function databaseMiddleware(_req: Request, res: Response, next: NextFunction) {
  try {
    await connectDB();
    next();
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: "Database connection failed" });
  }
}
