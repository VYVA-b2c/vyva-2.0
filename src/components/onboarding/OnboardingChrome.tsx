import "./lightSetup.css";
import { Globe2 } from "lucide-react";
import type { ReactNode } from "react";
import { VyvaWordmark } from "@/components/VyvaWordmark";
import { useLanguage } from "@/i18n";

type OnboardingChromeProps = {
  back?: ReactNode;
  children: ReactNode;
  mainClassName?: string;
};

export function OnboardingChrome({ back, children, mainClassName = "" }: OnboardingChromeProps) {
  const { language, setLanguage, languages } = useLanguage();

  return (
    <div className="light-setup">
      <header>
        {back}
        <VyvaWordmark className="h-auto w-[103px] min-w-0" />
        <label>
          <Globe2 size={15} className="text-vyva-purple" />
          <span className="sr-only">Language</span>
          <select
            value={language}
            onChange={(event) => setLanguage(event.target.value)}
            aria-label="Language"
            className="bg-transparent font-body text-[16px] font-extrabold text-vyva-purple outline-none"
            data-testid="select-onboarding-language"
          >
            {languages.map((item) => (
              <option key={item.code} value={item.code}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </header>

      <main className={mainClassName}>
        {children}
      </main>
    </div>
  );
}
