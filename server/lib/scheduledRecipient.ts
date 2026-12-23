import { createHmac } from "node:crypto";

export function recipientHash(key: string, phone: string) {
  return createHmac("sha256", key).update("scheduled-destination-v1:" + phone).digest("hex");
}
