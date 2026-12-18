import type { Response } from "express";

type Payload<T> = {
  statusCode?: number;
  message: string;
  data?: T;
};

export function sendResponse<T>(res: Response, { statusCode = 200, message, data }: Payload<T>) {
  res.status(statusCode).json({ success: true, message, data: data ?? null });
}
