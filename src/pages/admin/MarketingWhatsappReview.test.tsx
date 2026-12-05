import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/queryClient";
import MarketingWhatsappReview from "./MarketingWhatsappReview";
vi.mock("@/lib/queryClient", () => ({ apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
describe("WhatsApp manual review", () => {
  it("only sends after a separate click, permission evidence and checkbox", async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce({ ok: true, json: async () => ({ review: { recipient: "+41767015851", name: "Pierre", sender: "+34608471713", senderName: "CasaMia", templateName: "welcome_fr", language: "fr", message: "Bonjour Pierre", reviewHash: "hash" } }) } as Response).mockResolvedValueOnce({ ok: true, json: async () => ({ status: "accepted" }) } as Response);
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
  it("shows connection errors without a send button", async () => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: false, json: async () => ({ error: "WhatsApp API access is not connected." }) } as Response);
    render(<MarketingWhatsappReview draftId="draft" />);
    fireEvent.click(screen.getByText("Review WhatsApp"));
    await screen.findByRole("alert");
    expect(screen.queryByText("Send this WhatsApp message now")).not.toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
});
