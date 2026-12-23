import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/queryClient";
import MarketingWhatsappReview from "./MarketingWhatsappReview";
vi.mock("@/lib/queryClient", () => ({ apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
describe("WhatsApp manual review", () => {
  it("only sends after a separate click, permission evidence and checkbox", async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce({ ok: true, json: async () => ({ review: { recipient: "+41767015851", name: "Pierre", sender: "+34856634176", senderName: "VYVA health", templateName: "welcome_fr", language: "fr", message: "Bonjour Pierre", reviewHash: "hash", sendReady: true, blockers: [] } }) } as Response).mockResolvedValueOnce({ ok: true, json: async () => ({ status: "accepted" }) } as Response);
    render(<MarketingWhatsappReview draftId="draft" />);
    fireEvent.click(screen.getByText("Review WhatsApp"));
    await screen.findByText("Bonjour Pierre");
    expect(apiFetch).toHaveBeenCalledTimes(1);
    const send = screen.getByText("Send this WhatsApp message now");
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Permission verified in enquiry on 5 December" } });
    expect(send).toBeEnabled(); expect(apiFetch).toHaveBeenCalledTimes(1);
    fireEvent.click(send);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    expect(vi.mocked(apiFetch).mock.calls[1][1]?.method).toBe("POST");
    await screen.findByText(/Meta accepted this message/);
    expect(screen.queryByText("Send this WhatsApp message now")).not.toBeInTheDocument();
  });
  it("shows the saved follow-up while Meta is disconnected, without sending controls", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: true, json: async () => ({ review: { recipient: "+41767015851", name: "Pierre", sender: "+34856634176", senderName: "VYVA WhatsApp", templateName: "web_visit_module_vitals_b2c_fr", language: "fr", message: "Bonjour Pierre, voici le suivi", reviewHash: "hash", sendReady: false, blockers: ["Meta WhatsApp API access is not connected yet."] } }) } as Response);
    render(<MarketingWhatsappReview draftId="followup" />);
    fireEvent.click(screen.getByText("Review WhatsApp"));
    await screen.findByText("Bonjour Pierre, voici le suivi");
    expect(screen.getByText("Meta WhatsApp API access is not connected yet.")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByText("Send this WhatsApp message now")).not.toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
  it("labels a verified reply window without claiming Meta template approval", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: true, json: async () => ({ review: { recipient: "+41767015851", name: "Pierre", sender: "+34856634176", senderName: "VYVA health", templateName: "web_visit_module_vitals_b2c_fr", language: "fr", message: "Bonjour Pierre", reviewHash: "hash", sendReady: true, blockers: [], messageType: "text", replyWindowExpiresAt: "2026-12-07T10:00:00Z" } }) } as Response);
    render(<MarketingWhatsappReview draftId="followup" />);
    fireEvent.click(screen.getByText("Review WhatsApp"));
    await screen.findByText(/Reply to a verified incoming message/);
    expect(screen.queryByText("Approved Meta template")).not.toBeInTheDocument();
    expect(screen.getByText("Send this WhatsApp message now")).toBeDisabled();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
  it("shows connection errors without a send button", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: false, json: async () => ({ error: "WhatsApp API access is not connected." }) } as Response);
    render(<MarketingWhatsappReview draftId="draft" />);
    fireEvent.click(screen.getByText("Review WhatsApp"));
    await screen.findByRole("alert");
    expect(screen.queryByText("Send this WhatsApp message now")).not.toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
});
