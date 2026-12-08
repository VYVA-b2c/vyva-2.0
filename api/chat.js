import { generateLiveChatReply } from "../server/lib/liveChat.js";

export const config = { maxDuration: 30 };

function parseBody(body) {
  if (typeof body === "string") {
    try { return JSON.parse(body); } catch { return {}; }
  }
  return body && typeof body === "object" ? body : {};
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return void res.status(204).end();
  if (req.method !== "POST") return void res.status(405).json({ error:"Method not allowed" });
  res.status(200).json(await generateLiveChatReply(parseBody(req.body)));
}
