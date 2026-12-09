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
    const data = await response.json();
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
