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
  serverUrl: () => (process.env.SERVER_URL ?? `http://localhost:${process.env.PORT ?? 5000}`).replace(/\/$/, ""),
  stripeKey: () => process.env.STRIPE_SECRET_KEY ?? "",
  stripeWebhookSecret: () => process.env.STRIPE_WEBHOOK_SECRET ?? "",
  sslcz: () => ({
    storeId: process.env.SSLCZ_STORE_ID ?? "",
    password: process.env.SSLCZ_STORE_PASSWORD ?? "",
    sandbox: (process.env.SSLCZ_SANDBOX ?? "true") !== "false",
  }),
  cronSecret: () => process.env.CRON_SECRET ?? "",
  ablyKey: () => process.env.ABLY_API_KEY ?? "",
  internalSecret: () => process.env.INTERNAL_SECRET ?? "",
};
