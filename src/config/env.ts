export function clientOrigins() {
  return (process.env.CLIENT_URL ?? "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);
}

export function clientUrl() {
  return clientOrigins()[0];
}

export const env = {
  port: Number(process.env.PORT ?? 5000),
  imgbbKey: () => process.env.IMGBB_API_KEY ?? "",
  geminiKey: () => process.env.GEMINI_API_KEY ?? "",
  isVercel: Boolean(process.env.VERCEL),
};
