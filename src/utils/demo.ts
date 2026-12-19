import type { UserDoc } from "../types/index.js";

export const DEMO_EMAILS = new Set(["demo.user@khayal.art", "demo.artist@khayal.art", "demo.nadia@khayal.art"]);
const SAMPLE_DOMAIN = "@sample.khayal.art";

export const isDemo = (user: Pick<UserDoc, "email">) => DEMO_EMAILS.has(user.email);
export const isSample = (user: Pick<UserDoc, "email">) => isDemo(user) || user.email.endsWith(SAMPLE_DOMAIN);
