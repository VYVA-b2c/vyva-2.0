export class LinkedInCampaignAssociationError extends Error {}

type CampaignLink = { id: string; campaign_id: string; content_asset_id: string | null; channel: string };

/** Resolve the authoritative channel association before allowing a provider request. */
export async function publishLinkedInCampaignVariant<Link extends CampaignLink, Published>(options: {
  contentId: string;
  legacyCampaignId?: unknown;
  loadLinks: () => Promise<Link[]>;
  loadCampaign: (campaignId: string) => Promise<{ channelRows: Link[] } | null>;
  publish: () => Promise<Published>;
}) {
  const links = await options.loadLinks();
  if (links.length !== 1) throw new LinkedInCampaignAssociationError("This LinkedIn variant needs exactly one campaign association before publishing.");
  const link = links[0];
  if (link.content_asset_id !== options.contentId || link.channel !== "linkedin" ||
      (options.legacyCampaignId && options.legacyCampaignId !== link.campaign_id)) {
    throw new LinkedInCampaignAssociationError("This LinkedIn variant has an inconsistent campaign association. Review its campaign before publishing.");
  }
  const campaign = await options.loadCampaign(link.campaign_id);
  const linkedChannel = campaign?.channelRows.find((row) => row.id === link.id &&
    row.content_asset_id === options.contentId && row.channel === "linkedin");
  if (!linkedChannel) throw new LinkedInCampaignAssociationError("The linked LinkedIn campaign channel no longer exists.");
  return { linkedChannel, published: await options.publish() };
}
