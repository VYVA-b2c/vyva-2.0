import { beforeEach, expect, it, vi } from "vitest";
import { saveHealthDelivery } from "./vyvaHealthDelivery.js";
import { qaInvitePurpose } from "../routes/vyvaHealthWhatsAppQa.js";

const { tx, lockedRows, pendingRows, write } = vi.hoisted(() => {
  const lockedRows = vi.fn();
  const pendingRows = vi.fn();
  const write = vi.fn(() => ({ where: vi.fn() }));
  const tx = {
    execute: vi.fn(),
    select: vi.fn().mockImplementation((projection?: object) => ({ from: () => ({ where: () => ({
      limit: () => projection ? pendingRows() : { for: lockedRows },
    }) }) })),
    update: vi.fn(() => ({ set: write })),
  };
  return { tx, lockedRows, pendingRows, write };
});
vi.mock("../db.js", () => ({ db: { transaction: (run: (transaction: typeof tx) => unknown) => run(tx) } }));

const receipt = { id: "wamid.fixture", recipient: "+15555550123", status: "delivered" as const, at: "2026-12-14T21:32:00Z", errors: [] };

beforeEach(() => {
  vi.clearAllMocks();
  pendingRows.mockResolvedValue([]);
});

it("persists verified delivery separately from QA submission status", async () => {
  lockedRows.mockResolvedValue([{ id: "invite", purpose: qaInvitePurpose, status: "accepted", metadata: { senderPhoneNumberId: "1415540394986232" } }]);
  await expect(saveHealthDelivery(receipt)).resolves.toBe(true);
  expect(write).toHaveBeenCalledWith({ metadata: {
    senderPhoneNumberId: "1415540394986232", deliveryStatus: "delivered",
    deliveryStatusAt: receipt.at, deliveryErrors: [], webhookSignatureVerified: true,
  } });
});

it("does not overwrite a QA read receipt with an older delivery status", async () => {
  lockedRows.mockResolvedValue([{ id: "invite", purpose: qaInvitePurpose, status: "accepted", metadata: { deliveryStatus: "read" } }]);
  await expect(saveHealthDelivery(receipt)).resolves.toBe(false);
  expect(write).not.toHaveBeenCalled();
});

