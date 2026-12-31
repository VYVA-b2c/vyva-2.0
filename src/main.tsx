import { createRoot } from "react-dom/client";

import App from "./App.tsx";
import "./index.css";
import "./i18n/index.ts";
import { registerServiceWorker } from "./registerServiceWorker.ts";
import { installDynamicImportRecovery } from "./dynamicImportRecovery.ts";

import { protectLegacyDual } from "./games/shared/dualRecovery";
if (location.pathname !== "/shared-coach-frame") protectLegacyDual();
installDynamicImportRecovery();

const root = createRoot(document.getElementById("root")!);
if (location.pathname === "/shared-coach-frame") {
  document.getElementById("vyva-launch")?.remove();
  void import("./games/shared/SharedFrame").then(({default: Frame}) => root.render(<Frame />));
} else {
  root.render(<App />);
  registerServiceWorker();
}

const launchOverlay = document.getElementById("vyva-launch");
if (launchOverlay) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const visibleDurationMs = reduceMotion ? 650 : 2200;

  window.setTimeout(() => {
    launchOverlay.classList.add("vyva-launch--leaving");
    window.setTimeout(() => launchOverlay.remove(), reduceMotion ? 0 : 420);
  }, visibleDurationMs);
}
