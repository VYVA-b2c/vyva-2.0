import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/queryClient";
import MarketingCommunicationsWorkspace from "./MarketingCommunicationsWorkspace";

vi.mock("@/lib/queryClient", () => ({ apiFetch: vi.fn() }));
const api = vi.mocked(apiFetch);
const ok = (payload: unknown) => Promise.resolve({ ok: true, json: async () => payload } as Response);

const contacts = [{ id: "pierre", audienceType: "b2c", fullName: "Pierre Martin", email: null, phoneNumber: null, whatsappNumber: "+41767015851", language: "fr", vertical: null, category: null }];
const inbound = {
  id: "in-pierre", title: "web_visit_whatsapp_reply_fr__generated", channel: "whatsapp", language: "fr", status: "draft", subject: null,
  body: "Bonjour Pierre, voici la réponse proposée.", source: "vyva", lovableExternalId: "vyva_health_inbound:wamid-in-pierre",
  createdAt: "2026-12-07T08:54:54.000Z",
  metadata: { contactId: "pierre", recipientName: "Pierre Martin", recipientPhone: "+41767015851", audience: "b2c", language: "fr", draftKind: "whatsapp_reply_followup", inboundMessageId: "wamid-in-pierre", originalInboundText: "Oui", receivedAt: "2026-12-07T08:54:53.000Z", webhookSignatureVerified: true, whatsappPermissionEvidence: "Permission confirmed" },
  designJson: { contentType: "whatsapp_reply" },
};
const pendingDraft = {
  id: "draft-pierre", title: "web_visit_whatsapp_reply_fr__draft", channel: "whatsapp", language: "fr", status: "draft", subject: null,
  body: "Bonjour Pierre, voici une réponse à vérifier.", source: "vyva", lovableExternalId: null,
  createdAt: "2026-12-07T08:55:00.000Z",
  metadata: { contactId: "pierre", recipientName: "Pierre Martin", recipientPhone: "+41767015851", audience: "b2c", language: "fr", draftKind: "whatsapp_reply_followup", inboundMessageId: "wamid-pierre-2", manualWhatsappAttempt: { status: "manual_failed" }, originalInboundText: "Question", receivedAt: "2026-12-07T08:55:00.000Z", webhookSignatureVerified: true, whatsappPermissionEvidence: "Permission confirmed" },
  designJson: { contentType: "whatsapp_reply" },
};
const templates = ["fr", "en", "es", "de", "pt"].flatMap((language) => ["b2b", "b2c"].map((audience) => ({
  id: `${audience}-${language}`, title: `web_visit_first_welcome_${audience}_${language}`, channel: "whatsapp", language, status: "draft", subject: null,
  body: `Welcome copy ${audience} ${language}`, source: "vyva", lovableExternalId: null,
  metadata: { audienceType: audience, templateKind: "web_visit_first_welcome", metaWhatsappTemplate: { status: "APPROVED" }, vertical: audience === "b2b" ? "healthcare" : null },
  designJson: { purpose: "welcome", audience },
})));
const noIdInbound = { ...inbound, id: "pierre-no-id", title: "Pierre follow-up", body: "A new message", lovableExternalId: null, metadata: { ...inbound.metadata, inboundMessageId: "", inboundReplyKey: "pierre-key", originalInboundText: "A new message", receivedAt: "2026-12-07T08:56:00.000Z" } };
const otherContactDraft = { ...pendingDraft, id: "amelie-draft", title: "Amelie draft", body: "Amelie reply copy", metadata: { contactId: "amelie", recipientName: "Amelie Dupont", recipientPhone: "+33123456789", audience: "b2c", language: "fr", draftKind: "whatsapp_reply_followup", inboundMessageId: "" } };
const content = [inbound, pendingDraft, noIdInbound, otherContactDraft, ...templates, { id: "social-1", title: "Brain Coach - LinkedIn", channel: "linkedin", language: "en", status: "review", subject: null, body: "Social only", source: "social_studio", lovableExternalId: null, metadata: { socialStudio: { approvalStatus: "pending" } } }];
const communications = [
  { id: "sent-pierre", channel: "whatsapp", recipient: "+41767015851", purpose: "marketing_manual_meta_whatsapp", status: "read", provider_message_id: "meta-read-id", body: "Bonjour Pierre, voici la réponse proposée.", metadata: { draftId: "in-pierre", deliveryStatus: "read", consentEvidence: "Permission confirmed" }, sent_at: null, created_at: "2026-12-07T09:26:29.000Z" },
  { id: "sent-amelie", channel: "whatsapp", recipient: "+33123456789", purpose: "marketing_manual_meta_whatsapp", status: "read", provider_message_id: "meta-amelie-id", body: "Amelie reply copy", metadata: { draftId: "amelie-draft", deliveryStatus: "read" }, sent_at: null, created_at: "2026-12-07T09:30:00.000Z" },
];

function renderWorkspace() {
  return render(<MemoryRouter initialEntries={["/admin/marketing/content?comm_language=French"]}><MarketingCommunicationsWorkspace content={content} contacts={contacts} /></MemoryRouter>);
}

describe("Marketing communications workspace", () => {
  beforeEach(() => {
    api.mockReset();
    api.mockImplementation((url, options) => {
      if (String(url).endsWith("/communications")) return ok({ communications });
      if (String(url).endsWith("/conversation-state") && options?.method === "PATCH") return ok({ state: { conversationKey: "pierre", lastReadInboundId: "in-pierre" } });
      if (String(url).endsWith("/conversation-state")) return ok({ states: [] });
      return ok({});
    });
  });

  it("refreshes delivery history when the parent reloads drafts after a manual send", async () => {
    api.mockImplementation((url) => ok(String(url).endsWith("/communications") ? { communications: [] } : { states: [] }));
    const view = render(<MemoryRouter><MarketingCommunicationsWorkspace content={[pendingDraft]} contacts={contacts} /></MemoryRouter>);
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    const accepted = { ...communications[0], id: "accepted", status: "accepted", metadata: { draftId: pendingDraft.id } };
    api.mockImplementation((url) => ok(String(url).endsWith("/communications") ? { communications: [accepted] } : { states: [] }));
    view.rerender(<MemoryRouter><MarketingCommunicationsWorkspace content={[{ ...pendingDraft, metadata: { ...pendingDraft.metadata, manualWhatsappAttempt: { status: "accepted" } } }]} contacts={contacts} /></MemoryRouter>);
    expect(await screen.findByRole("tab", { name: /Sent 1/ })).toBeInTheDocument();
    expect(api.mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
  });

  it("shows Rosa's internal flags on her card and details, and includes draft-status flags in Needs review", async () => {
    const notes = ["Review duplicate website submissions together.", "WhatsApp permission has not been established."];
    const rosa = { ...pendingDraft, id: "rosa", language: "es", body: "Hola Rosa", metadata: { contactId: "rosa", recipientName: "Rosa", recipientPhone: "+34650383500", requiresHumanReview: true, reviewNotes: notes } };
    render(<MemoryRouter><MarketingCommunicationsWorkspace content={[rosa, { ...pendingDraft, id: "ordinary" }]} contacts={[]} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("tab", { name: /Drafts/ }));
    fireEvent.change(screen.getByLabelText("Review status"), { target: { value: "review" } });
    expect(await screen.findByText(/Rosa · Spanish · Personalised outgoing draft/)).toBeInTheDocument();
    expect(screen.queryByText(/Unknown contact · French · Personalised outgoing draft/)).not.toBeInTheDocument();
    const card = screen.getByLabelText("Internal review notes");
    notes.forEach((note) => expect(within(card).getByText(note)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    const dialog = screen.getByRole("dialog");
    notes.forEach((note) => expect(within(dialog).getByText(note)).toBeInTheDocument());
    expect(within(dialog).getByText("Hola Rosa")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Review WhatsApp" })).toBeEnabled();
    expect(within(dialog).queryByRole("button", { name: "Send this WhatsApp message now" })).not.toBeInTheDocument();
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(api.mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
  });

  it("shows Pierre's stored incoming text and a chronological provider-confirmed reply", async () => {
    renderWorkspace();
    expect(await screen.findByText(/Pierre Martin · French · Incoming WhatsApp reply/)).toBeInTheDocument();
    expect(screen.getByText("Needs reply")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Pierre Martin · French · Incoming WhatsApp reply/ }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Oui")).toBeInTheDocument();
    const timelineLabels = within(dialog).getAllByText(/^(Incoming|VYVA reply) ·/);
    expect(timelineLabels.map((node) => node.textContent?.split(" · ")[0])).toEqual(["Incoming", "Incoming", "Incoming", "VYVA reply"]);
    expect(within(dialog).queryByText("Amelie reply copy")).not.toBeInTheDocument();
    expect(screen.getAllByText(/Meta signature verified/).length).toBeGreaterThan(0);
  });

  it("combines audience and language filters and keeps the five supported languages distinct", async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole("tab", { name: /Templates/ }));
    fireEvent.change(screen.getByLabelText("Audience"), { target: { value: "B2B" } });
    fireEvent.change(screen.getByLabelText("Language"), { target: { value: "Portuguese" } });
    expect(await screen.findByText("First welcome · B2B · Portuguese")).toBeInTheDocument();
    expect(screen.getByText(/Showing 1 of 10 records/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Language"), { target: { value: "German" } });
    expect(await screen.findByText("First welcome · B2B · German")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Language"), { target: { value: "French" } });
    expect(await screen.findByText("First welcome · B2B · French")).toBeInTheDocument();
  });

  it("saves read state and requires a separate manual review without issuing a send request", async () => {
    renderWorkspace();
    await screen.findByText(/Pierre Martin · French · Incoming WhatsApp reply/);
    fireEvent.click(screen.getByRole("button", { name: "Mark read" }));
    await waitFor(() => expect(api).toHaveBeenCalledWith("/api/admin/marketing/conversation-state", expect.objectContaining({ method: "PATCH" })));
    fireEvent.click(screen.getByRole("tab", { name: /Drafts/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Pierre Martin · French · Personalised outgoing draft/ }));
    expect(await screen.findByRole("button", { name: "Review WhatsApp" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Send this WhatsApp message now" })).not.toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByText("Provider result: Failed")).toBeInTheDocument();
    expect(api.mock.calls.some(([url, options]) => /send|dispatch/i.test(String(url)) || /send|dispatch/i.test(String(options?.method ?? "")))).toBe(false);
  });

  it("keeps social content in its own section and reports the read delivery state", async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole("tab", { name: /Sent/ }));
    expect(await screen.findByText(/Pierre Martin · French · Outgoing WhatsApp/)).toBeInTheDocument();
    expect((await screen.findAllByText("Read")).some((node) => node.tagName !== "OPTION")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    fireEvent.click(screen.getByRole("tab", { name: /Social content/ }));
    expect(await screen.findByText(/Brain Coach - LinkedIn/)).toBeInTheDocument();
  });
});
