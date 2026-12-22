import type { ReactNode } from "react";
import { Bookmark, ChevronRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useOptionalProfile } from "@/contexts/ProfileContext";
import { useLanguage } from "@/i18n";

export const memoriesPath = "/settings/privacy?section=memories";

const labels = {
  en: ["My Memories", "Choose what VYVA remembers about you.", "Your coaches can remember your preferred pace if you choose."],
  de: ["Meine Erinnerungen", "Bestimmen Sie, was VYVA sich über Sie merkt.", "Auf Wunsch merken sich Ihre Coaches Ihr bevorzugtes Tempo."],
  es: ["Mis recuerdos", "Elige qué recuerda VYVA de ti.", "Si quieres, tus entrenadores pueden recordar tu ritmo preferido."],
  fr: ["Mes souvenirs", "Choisissez ce que VYVA retient de vous.", "Si vous le souhaitez, vos coachs peuvent retenir votre rythme préféré."],
  pt: ["As minhas memórias", "Escolha o que a VYVA memoriza sobre si.", "Se quiser, os seus treinadores podem memorizar o seu ritmo preferido."],
};

type MemoryAccessProps = {
  children: (title: string, description: string, coachHint: string) => ReactNode;
};

// Use the same profile and feature gate as the privacy panel. A shortcut never reads memories.
export function MemoryAccess({ children }: MemoryAccessProps) {
  if (import.meta.env.VITE_SHARED_MEMORY !== "1") return null;
  return <ProfileMemoryAccess>{children}</ProfileMemoryAccess>;
}

function ProfileMemoryAccess({ children }: MemoryAccessProps) {
  const profile = useOptionalProfile()?.profile;
  const { language } = useLanguage();
  if (!profile?.profileId) return null;
  const [title, description, hint] = labels[language as keyof typeof labels] ?? labels.en;
  return <>{children(title, description, hint)}</>;
}

export function CoachMemoryLink() {
  return (
    <MemoryAccess>
      {(title, _, hint) => <CoachLink title={title} hint={hint} />}
    </MemoryAccess>
  );
}

function CoachLink({ title, hint }: { title: string; hint: string }) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(memoriesPath)}
      className="vyva-tap mx-auto mt-3 flex min-h-12 w-full max-w-[500px] items-center gap-3 rounded-2xl bg-[#F6F0FC] px-4 py-3 text-left text-[#47206E]">
      <Bookmark size={22} className="shrink-0" aria-hidden="true" />
      <span className="flex-1">
        <strong className="block text-[18px] leading-tight">{title}</strong>
        <span className="mt-1 block text-[16px] font-medium leading-snug">{hint}</span>
      </span>
      <ChevronRight className="shrink-0" size={20} aria-hidden="true" />
    </button>
  );
}
