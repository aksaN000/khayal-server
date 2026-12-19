import { createHmac, randomBytes } from "node:crypto";
import type { ObjectId } from "mongodb";
import { env } from "../config/env.js";

export type RealtimeEvent = { kind: "message" | "read" | "notification" | "typing"; conversationId?: string; by?: string; from?: string };

const REST = "https://rest.ably.io";
const TOKEN_TTL = 60 * 60 * 1000;

export const channelFor = (personId: ObjectId | string) => `user:${String(personId)}`;

function keyParts() {
  const key = env.ablyKey();
  const split = key.indexOf(":");
  return split > 0 ? { key, name: key.slice(0, split), secret: key.slice(split + 1) } : null;
}

export const realtimeReady = () => keyParts() !== null;

export function tokenRequestFor(personId: string) {
  const parts = keyParts();
  if (!parts) return null;
  const request = {
    keyName: parts.name,
    ttl: TOKEN_TTL,
    capability: JSON.stringify({ [channelFor(personId)]: ["subscribe"] }),
    clientId: personId,
    timestamp: Date.now(),
    nonce: randomBytes(16).toString("hex"),
  };
  const text = [request.keyName, request.ttl, request.capability, request.clientId, request.timestamp, request.nonce].join("\n") + "\n";
  return { ...request, mac: createHmac("sha256", parts.secret).update(text).digest("base64") };
}

export async function publish(people: (ObjectId | string)[], event: RealtimeEvent) {
  const parts = keyParts();
  const unique = [...new Set(people.map(String))];
  if (!parts || unique.length === 0) return;
  const auth = `Basic ${Buffer.from(parts.key).toString("base64")}`;
  const send = Promise.all(
    unique.map((id) =>
      fetch(`${REST}/channels/${encodeURIComponent(channelFor(id))}/messages?clientType=server`, {
        method: "POST",
        headers: { Authorization: auth, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "update", data: event }),
      }).catch(() => null),
    ),
  );
  await Promise.race([send, new Promise((resolve) => setTimeout(resolve, 1500))]);
}
