import { it } from "vitest";

it("keeps check-in extraction and recall within the five-language vocabulary", async () => {
  await import("../../scripts/test-checkin-quality.mjs");
});
