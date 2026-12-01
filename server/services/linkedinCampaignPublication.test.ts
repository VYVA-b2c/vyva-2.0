import { describe, expect, it, vi } from "vitest";
import { publishLinkedInCampaignVariant } from "./linkedinCampaignPublication.js";

const link = { id: "channel", campaign_id: "campaign", content_asset_id: "copy", channel: "linkedin" };
function fixture() {
  return { contentId: "copy", loadLinks: vi.fn(async () => [link]),
    loadCampaign: vi.fn(async () => ({ channelRows: [link] })),
    publish: vi.fn(async () => ({ postUrn: "mock-post", publishedAt: "fixture" })) };
}
describe("LinkedIn campaign publication association (mock provider only)", () => {
  it("publishes normal generated copy without legacy metadata and returns the actual channel", async () => {
    const options = fixture();
    const result = await publishLinkedInCampaignVariant(options);
    expect(options.loadCampaign).toHaveBeenCalledWith("campaign");
    expect(options.publish).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ linkedChannel: link, published: { postUrn: "mock-post", publishedAt: "fixture" } });
  });
  it.each([[], [link, { ...link, id: "second", campaign_id: "other" }],
    [{ ...link, channel: "email" }], [{ ...link, content_asset_id: "other" }]])(
    "rejects missing, ambiguous or incorrect associations before publishing: %j", async (...args) => {
      const options = fixture();
      options.loadLinks.mockResolvedValue(args as typeof link[]);
      await expect(publishLinkedInCampaignVariant(options)).rejects.toThrow();
      expect(options.publish).not.toHaveBeenCalled();
    });
  it("rejects stale metadata pointing at a different campaign", async () => {
    const options = fixture();
    await expect(publishLinkedInCampaignVariant({ ...options, legacyCampaignId: "other" })).rejects.toThrow("inconsistent");
    expect(options.publish).not.toHaveBeenCalled();
  });
  it("rejects a deleted channel without contacting the provider", async () => {
    const options = fixture();
    options.loadCampaign.mockResolvedValue({ channelRows: [] });
    await expect(publishLinkedInCampaignVariant(options)).rejects.toThrow("no longer exists");
    expect(options.publish).not.toHaveBeenCalled();
  });
});
