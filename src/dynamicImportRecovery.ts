import { getServiceWorkerBuildToken } from "./registerServiceWorker";

const RECOVERY_KEY_PREFIX = "vyva-dynamic-import-recovery";

type RecoveryOptions = {
  buildToken: string;
  reload: () => void;
  storage: Pick<Storage, "getItem" | "setItem">;
};

export function recoverFromVitePreloadError(event: Event, options: RecoveryOptions) {
  const recoveryKey = `${RECOVERY_KEY_PREFIX}:${options.buildToken}`;

  // Let Vite surface a persistent failure after one attempted refresh instead
  // of trapping the page in a reload loop.
  if (options.storage.getItem(recoveryKey) === "attempted") return false;

  event.preventDefault();
  options.storage.setItem(recoveryKey, "attempted");
  options.reload();
  return true;
}

export function installDynamicImportRecovery() {
  const buildToken = getServiceWorkerBuildToken();

  window.addEventListener("vite:preloadError", (event) => {
    recoverFromVitePreloadError(event, {
      buildToken,
      reload: () => window.location.reload(),
      storage: window.sessionStorage,
    });
  });
}
