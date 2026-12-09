import type { Request, Response } from "express";

const CALLING_SETTINGS_URL = "https://graph.facebook.com/v27.0/1415540394986232/settings";

export async function getVyvaHealthCallingDiagnostic(_req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  const token = process.env.META_VYVA_HEALTH_ACCESS_TOKEN?.trim();
  if (!token) return res.status(503).json({ settingsReadable: false, reason: "credential_missing" });

  try {
    const response = await fetch(CALLING_SETTINGS_URL, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    // `response.json()` is `unknown`, so the three reads below do not typecheck
    // without a shape. Declared rather than cast at each use, and deliberately
    // `unknown` at the leaves: every field is still validated at runtime below
    // (Number.isInteger, the status allowlist, the visibility regex), because
    // this is an external API response and the shape is a claim, not a promise.
    const data = (await response.json()) as {
      error?: { code?: unknown } | null;
      calling?: { status?: unknown; call_icon_visibility?: unknown } | null;
    } | null;
    if (!response.ok) {
      const code = data?.error?.code;
      return res.status(502).json({ settingsReadable: false, metaHttpStatus: response.status,
        ...(Number.isInteger(code) ? { metaCode: code } : {}) });
    }

    const status = data?.calling?.status;
    const visibility = data?.calling?.call_icon_visibility;
    return res.json({
      settingsReadable: true,
      callingStatus: status === "ENABLED" || status === "DISABLED" ? status : null,
      callIconVisibility: typeof visibility === "string" && /^[A-Z_]{1,40}$/.test(visibility) ? visibility : null,
    });
  } catch {
    return res.status(502).json({ settingsReadable: false, reason: "meta_unavailable" });
  }
}
