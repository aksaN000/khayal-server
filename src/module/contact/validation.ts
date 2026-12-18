import { z } from "zod";

export const TOPICS = ["A work or a print", "An order or delivery", "Becoming an artist on Khayal", "Something else"] as const;

export const contactSchema = z.object({
  name: z.string({ error: "Enter your name" }).trim().min(2, "Enter your name").max(80),
  email: z.email("Enter a valid email address"),
  topic: z.enum(TOPICS, { error: "Choose a topic" }),
  message: z.string({ error: "Write your message" }).trim().min(10, "Write at least 10 characters").max(2000, "Keep the message under 2000 characters"),
});
