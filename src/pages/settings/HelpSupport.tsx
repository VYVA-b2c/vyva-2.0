import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Bell, Check, ChevronDown, Copy, CreditCard, ExternalLink, FileText, Mail, MessageSquare, Shield, UserRound } from "lucide-react";
import { CanonicalDetailFlowShell, CanonicalVoiceButton } from "@/components/CanonicalDetailFlowShell";
import { useLanguage } from "@/i18n";
import { APP_VERSION } from "@/lib/appInfo";
import { buildMailtoUrl, SUPPORT_EMAIL, PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from "./supportLinks";
import "./settings.css";

const topics = [
  { id: "account", path: "/settings/account", icon: UserRound, color: "bg-[#F1E8FF] text-[#6B21A8]", label: "myAccount" },
  { id: "alerts", path: "/settings/notifications", icon: Bell, color: "bg-[#E0F7F1] text-[#076B60]", label: "notifications" },
  { id: "plan", path: "/settings/subscription", icon: CreditCard, color: "bg-[#FFF0DC] text-[#A14609]", label: "planBilling" },
] as const;

export default function HelpSupport() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Settings can be scrolled well below the fold when this route opens.
    content.current?.closest("main")?.scrollIntoView?.({ block: "start", behavior: "instant" });
  }, []);

  const [expanded, setExpanded] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const help = (key: string) => t("settings.home.help." + key);
  const row = (key: string) => t("settings.home.rows." + key);
  const email = (subject: string) => buildMailtoUrl(subject, "\n\n" + row("appVersion") + " " + APP_VERSION);

  useEffect(() => {
    if (copyState !== "copied") return;
    const timer = window.setTimeout(() => setCopyState("idle"), 2200);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  async function copyEmail() {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  return (
    <CanonicalDetailFlowShell
      shellContract={{
        shellId: "home.production", headerId: "detail.voice-touch", headerTitle: help("title"),
        containerId: "flow.rounded-card", bottomNavId: "home-sos-reports", composer: "hidden",
      }}
      frameClassName="help-support-frame"
      titleId="support-title"
      onBack={() => navigate("/settings")}
      backTestId="help-back"
      headerAction={<CanonicalVoiceButton label={help("voice")} contextHint="Help me find the right VYVA setting or contact support." agentSlug="settings" />}
      shellTestId="help-screen"
      contentTestId="help-content"
    >
      <div ref={content} className="settings-page mx-auto w-full max-w-[640px] space-y-5">
        <section className="support-contact rounded-[24px] border border-[#E5D6F8] bg-gradient-to-br from-[#F5EDFF] to-white px-4 pb-2 pt-4 shadow-sm">
          <a
            data-testid="button-settings-contact-support"
            href={email("VYVA support request")}
            className="flex min-h-[54px] items-center justify-center gap-2 rounded-full bg-vyva-purple px-3 py-2 text-center text-[18px] font-bold text-white"
          >
            <Mail size={21} aria-hidden />{help("email")}
          </a>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-x-1">
            <span className="select-all text-[16px] font-semibold">{SUPPORT_EMAIL}</span>
            <button type="button" onClick={copyEmail} aria-label={help("copy")} title={help("copy")}
              data-testid="help-copy" className="support-accent grid size-11 place-items-center rounded-full text-vyva-purple hover:bg-purple-100">
              {copyState === "copied" ? <Check size={19} aria-hidden /> : <Copy size={18} aria-hidden />}
            </button>
          </div>
          <p role="status" className="text-center text-[14px]">{copyState === "idle" ? "" : help(copyState)}</p>
        </section>

        <section>
          <h2 className="mb-2 px-1 text-[18px] font-bold">{help("questions")}</h2>
          <div className="settings-list divide-y divide-[#EEE6F4]">
            {topics.map(({ id, path, icon: Icon, color, label }) => {
              const open = expanded === id;
              return (
                <section key={id}>
                  <button type="button" className="flex min-h-[64px] w-full items-center gap-3 px-3 py-3 text-left"
                    aria-expanded={open} aria-controls={`answer-${id}`} data-testid={`help-question-${id}`}
                    onClick={() => setExpanded(open ? null : id)}>
                    <span className={`grid size-9 shrink-0 place-items-center rounded-[14px] ${color}`}><Icon size={19} aria-hidden /></span>
                    <span className="flex-1 text-[16px] font-bold leading-snug">{help(id)}</span>
                    <ChevronDown size={18} className={open ? "rotate-180" : ""} aria-hidden />
                  </button>
                  <div id={`answer-${id}`} hidden={!open} className="px-4 pb-2">
                    <p className="text-[16px] leading-snug">{help(id + "Answer")}</p>
                    <Link to={path} data-testid={`help-open-${id}`} className="support-accent inline-flex min-h-11 items-center gap-2 font-bold text-vyva-purple">
                      {row(label)} <ArrowRight size={17} aria-hidden />
                    </Link>
                  </div>
                </section>
              );
            })}
          </div>
        </section>

        <div className="settings-list divide-y divide-[#EEE6F4]">
          <a data-testid="button-settings-send-feedback" href={email("VYVA app feedback")} className="support-link">
            <MessageSquare size={19} aria-hidden />{row("sendFeedback")}<Mail size={17} aria-hidden />
          </a>
          <a data-testid="button-settings-privacy-policy" href={PRIVACY_POLICY_URL} target="_blank" rel="noreferrer" className="support-link">
            <Shield size={19} aria-hidden />{row("privacyPolicy")}<ExternalLink size={17} aria-hidden />
          </a>
          <a data-testid="button-settings-terms-of-service" href={TERMS_OF_SERVICE_URL} target="_blank" rel="noreferrer" className="support-link">
            <FileText size={19} aria-hidden />{row("termsOfService")}<ExternalLink size={17} aria-hidden />
          </a>
        </div>
        <p className="text-center text-[14px] font-medium opacity-80">{row("appVersion")} {APP_VERSION}</p>
      </div>
    </CanonicalDetailFlowShell>
  );
}
