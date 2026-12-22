import { useSearchParams } from "react-router-dom";
import { CoachConversation } from "./CoachConversation";
import { useEffect, useRef, useState } from "react";
import { useOptionalProfile } from "@/contexts/ProfileContext";
import { useLanguage } from "@/i18n";
import { apiFetch } from "@/lib/queryClient";
import { controls } from "@/lib/sharedMemoryControls.mjs";

const sharing = {
  en: [
    "Share a summary for 30 days",
    "Include individual details",
    "Share guidance preferences",
    "See permitted summary",
    "See individual details",
  ],
  de: [
    "Zusammenfassung 30 Tage teilen",
    "Einzelheiten einschließen",
    "Anleitungsvorlieben teilen",
    "Zusammenfassung ansehen",
    "Details ansehen",
  ],
  es: [
    "Compartir resumen durante 30 días",
    "Incluir detalles",
    "Compartir preferencias de guía",
    "Ver resumen",
    "Ver detalles",
  ],
  fr: [
    "Partager le résumé pendant 30 jours",
    "Inclure les détails",
    "Partager les préférences",
    "Voir le résumé",
    "Voir les détails",
  ],
  pt: [
    "Partilhar resumo durante 30 dias",
    "Incluir detalhes",
    "Partilhar preferências",
    "Ver resumo",
    "Ver detalhes",
  ],
};

export function MyMemories() {
  const [params] = useSearchParams();
  const expanded = params.get("section") === "memories";
  const profile = useOptionalProfile()?.profile?.profileId;
  const { language } = useLanguage();
  const [enabled, setEnabled] = useState<string>();
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = host.current;
    if (!node || !profile || import.meta.env.VITE_SHARED_MEMORY !== "1") return;
    const label = sharing[language as keyof typeof sharing] ?? sharing.en;

    let stopped = false;
    const request = async (cmd: object) => {
      if (stopped) throw Error();
      const res = await apiFetch("/api/shared-memory", {
        method: "POST",
        headers: { "x-vyva-memory-profile": profile },
        body: JSON.stringify(cmd),
      });
      if (!res.ok || stopped) throw Error();
      const data = await res.json();
      if (stopped) throw Error();
      if ((cmd as { op: string }).op === "review")
        setEnabled(data.status === "on" ? profile : undefined);
      return data;
    };
    const recipient = (body: HTMLElement) => {
      const output = document.createElement("output");
      for (const [index, op] of ["summary", "detail"].entries()) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label[3 + index];
        button.onclick = async () => {
          output.textContent = "";
          try {
            const r = await request({ op });
            output.textContent =
              (
                r.guidance ?? r.details.map((i: { text: string }) => i.text)
              ).join(" · ") || "—";
          } catch {
            output.textContent = "—";
          }
        };
        body.append(button);
      }
      body.append(output);
    };
    const emit = () => window.dispatchEvent(new Event("vyva-memory-changed"));
    const panel = controls(node, request, language, {
      expanded,
      recipient,
      changed: (cmd: { op: string }) => {
        if (cmd.op !== "save") emit();
      },

      permissions: (
        body: HTMLElement,
        change: (cmd: object) => void,
        state: {
          status: string;
          relatives?: Array<{ name: string; actor: string; role: string }>;
        },
      ) => {
        if (state.status !== "on") return;
        for (const r of state.relatives || []) {
          const row = document.createElement("article");
          const heading = document.createElement("strong");
          heading.textContent = (r.name || r.actor) + " · " + label[0];
          const detail = document.createElement("input");
          detail.type = "checkbox";
          const text = document.createElement("label");
          text.append(detail, " " + label[1]);
          const allow = document.createElement("button");
          allow.textContent = label[2];
          allow.onclick = () =>
            change({
              op: "grant",
              grant: {
                tenant: "consumer",
                role: r.role,
                actor: r.actor,
                until: new Date(Date.now() + 30 * 86400000).toISOString(),
                categories: ["guidance"],
                detail: detail.checked,
              },
            });
          row.append(heading, text, document.createElement("br"), allow);
          body.append(row);
        }
      },
    });
    return () => {
      stopped = true;
      panel.close();
    };
  }, [profile, language, expanded]);
  return (
    <>
      <div ref={host} />
      {profile && enabled === profile && (
        <CoachConversation key={profile} profile={profile} />
      )}
    </>
  );
}
