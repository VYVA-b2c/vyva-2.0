import { beforeEach, describe, expect, it, vi } from "vitest";
import { packagePortalStripe, PACKAGE_STRIPE_ACCOUNT } from "./packageBilling.js";

const mocks = vi.hoisted(() => ({ query: vi.fn(), retrieve: vi.fn(), key: vi.fn() }));
vi.mock("../db.js", () => ({ pool: { query: mocks.query } }));
vi.mock("stripe", () => ({
  default: class {
    accounts = { retrieve: mocks.retrieve };
    constructor(key: string) { mocks.key(key); }
  },
}));

describe("package billing portal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("STRIPE_PACKAGE_SECRET_KEY", "package-test");
    vi.stubEnv("STRIPE_SECRET_KEY", "legacy-test");
    mocks.retrieve.mockResolvedValue({ id: PACKAGE_STRIPE_ACCOUNT });
    mocks.query.mockResolvedValue({ rows: [{ account_id: "owner" }] });
    return () => { vi.unstubAllEnvs(); };
  });

  it("uses the verified package merchant for the purchasing account", async () => {
    expect(await packagePortalStripe("owner", "profile", "sub")).toBeTruthy();
    expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining("vyva_package_checkouts"), ["profile", "sub"]);
    expect(mocks.key).toHaveBeenCalledWith("package-test");
    expect(mocks.retrieve).toHaveBeenCalledOnce();
  });

  it("leaves legacy customers on the existing portal", async () => {
    mocks.query.mockResolvedValue({ rows: [] });
    expect(await packagePortalStripe("owner", "profile", "legacy")).toBeNull();
    expect(await packagePortalStripe("owner", "profile", null)).toBeNull();
    expect(mocks.key).not.toHaveBeenCalled();
  });

  it("does not grant access through a different account", async () => {
    await expect(packagePortalStripe("other", "profile", "sub")).rejects.toThrow("another account");
    expect(mocks.key).not.toHaveBeenCalled();
  });

  it("rejects a mismatched merchant", async () => {
    mocks.retrieve.mockResolvedValue({ id: "wrong" });
    await expect(packagePortalStripe("owner", "profile", "sub")).rejects.toThrow("account mismatch");
  });
});
