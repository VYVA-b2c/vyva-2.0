import type { MouseEvent } from "react";
import { apiFetch } from "@/lib/queryClient";
import { consoleOrigin } from "./workspaceAdmin";

export async function establishConsoleSession(href: string): Promise<boolean> {
  if (window.location.origin !== "https://v2.vyva.life" || window.location.pathname.startsWith("/dev/")) return false;
  const target = new URL(href).searchParams.get("return_to");
  const options = {
    method: "POST", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
    headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(12000),
  } as const;
  try {
    const issued = await apiFetch("/api/admin/console-handoff", { ...options, body: JSON.stringify({ target }) });
    if (!issued.ok) return false;
    const { code } = await issued.json();
    if (typeof code !== "string" || !/^[\w-]{43}$/.test(code)) return false;
    // Never use apiFetch cross-origin. The Admin bearer stays on Admin.
    const response = await fetch(consoleOrigin + "/api/v1/platform/admin-handoff", {
      ...options, credentials: "include", body: JSON.stringify({ code, target }),
    });
    return response.status === 204;
  } catch {
    return false;
  }
}

export function launchConsole(event: MouseEvent<HTMLAnchorElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.shiftKey || event.altKey ||
      event.ctrlKey || event.metaKey || window.location.pathname.startsWith("/dev/")) return;
  const href = event.currentTarget.href;
  event.preventDefault();
  // Reserve the tab during user activation. The ordinary sign-in link continues
  // a verified session and preserves return_to even if the cookie was blocked.
  const tab = window.open("about:blank", "_blank");
  if (tab) {
    tab.opener = null;
    tab.document.title = "Opening VYVA Console…";
    tab.document.body.textContent = "Opening VYVA Console…";
  }
  void establishConsoleSession(href).finally(() => {
    if (!tab) window.location.assign(href);
    else if (!tab.closed) tab.location.replace(href);
  });
}
