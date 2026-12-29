import { createHmac } from "node:crypto";

// Only the appointment-specific MAC leaves the server. It is valid solely
// during the matching dispatched conversation, never as a workspace key.
export function appointmentCredential(id) {
  const key = process.env.CHECKIN_VOICE_TOOL_SECRET;
  if (
    process.env.CHECKIN_VOICE_CHANGES_ENABLED !== "true" ||
    !key ||
    key.length < 32 ||
    typeof id !== "string" ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(id)
  )
    return;
  return createHmac("sha256", key)
    .update("checkin-voice-v1:" + id)
    .digest("hex");
}
