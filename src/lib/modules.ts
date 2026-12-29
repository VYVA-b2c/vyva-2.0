import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/queryClient";
import type { ModuleKey, ModuleState } from "../../shared/modules";

/** Null while module choice is switched off or cannot be read, so callers show nothing new. */
export async function loadModules(): Promise<ModuleState[] | null> {
  try {
    const reply = await apiFetch("/api/modules");
    const body = reply.ok ? await reply.json() : null;
    return body?.enabled === true && Array.isArray(body.modules) ? body.modules : null;
  } catch {
    return null;
  }
}
export async function saveModules(on: ModuleKey[]): Promise<ModuleState[]> {
  const reply = await apiFetch("/api/modules", { method: "PUT", body: JSON.stringify({ on }) });
  if (!reply.ok) throw new Error("Modules not saved");
  return (await reply.json()).modules;
}
export function useModules() {
  const [modules, setModules] = useState<ModuleState[] | null>(null);
  useEffect(() => {
    let active = true;
    void loadModules().then((found) => active && setModules(found));
    return () => { active = false; };
  }, []);
  return modules;
}
