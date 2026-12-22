import { MemoryAccess, memoriesPath } from "@/components/MemoryAccess";
import "./settings.css";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Bell,
  Bookmark,
  Bluetooth,
  CalendarClock,
  ChevronRight,
  CreditCard,
  Download,
  FileText,
  Handshake,
  Info,
  Lock,
  LogOut,
  type LucideIcon,
  MessageCircle,
  Moon,
  Shield,
  Star,
  Trash2,
  UserRound,
} from "lucide-react";
import {
  CanonicalDetailFlowShell,
  CanonicalVoiceButton,
  type CanonicalDetailFlowShellContract,
} from "@/components/CanonicalDetailFlowShell";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { useLanguage } from "@/i18n";
import { APP_VERSION } from "@/lib/appInfo";
import { apiFetch } from "@/lib/queryClient";

const TERMS_OF_SERVICE_URL = "https://vyva.life/terms-of-service";
const PRIVACY_POLICY_URL = "https://vyva.life/privacypolicy";
const SUPPORT_EMAIL = "support@vyva.life";
const SETTINGS_SHELL_CONTRACT: CanonicalDetailFlowShellContract = {
  shellId: "home.production",
  headerId: "detail.voice-touch",
  headerTitle: "Settings",
  containerId: "flow.rounded-card",
  bottomNavId: "home-sos-reports",
  composer: "hidden",
};

type BillingStatus = {
  status?: string | null;
  tier?: string | null;
  trial_days_remaining?: number | null;
  plan?: {
    name?: string | null;
  } | null;
};

function buildMailtoUrl(subject: string, body: string) {
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

interface RowProps {
  icon: LucideIcon;
  iconBg: string;
  iconColor: string;
  title: string;
  sub?: string;
  value?: string;
  onClick?: () => void;
  disabled?: boolean;
  danger?: boolean;
  "data-testid"?: string;
}

function Row({
  icon: Icon,
  iconBg,
  iconColor,
  title,
  sub,
  value,
  onClick,
  disabled,
  danger,
  "data-testid": testId,
}: RowProps) {
  const rowContent = (
    <>
      <div
        className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[14px]"
        style={{ background: iconBg, color: iconColor }}
      >
        <Icon size={20} />
      </div>
      <div className="min-w-0 flex-1">
        <p className={`text-[17px] font-bold leading-tight ${danger ? "settings-danger" : "text-inherit"}`}>{title}</p>
        {sub ? <p className={value || danger ? "mt-1 text-[14px] leading-snug opacity-80" : "sr-only"}>{sub}</p> : null}
      </div>
      {value ? <span className="max-w-[35%] break-words rounded-full bg-[#F5F0FF] px-2 py-1 text-[13px] font-bold text-[#60219F]">{value}</span> : null}
      {onClick ? <ChevronRight className="h-4 w-4 flex-shrink-0 opacity-60" /> : null}
    </>
  );

  if (!onClick) {
    return (
      <div
        data-testid={testId}
        className="flex min-h-[57px] w-full items-center gap-2.5 px-3 py-2 text-left"
      >
        {rowContent}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className="flex min-h-[57px] w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-vyva-purple/5 disabled:cursor-wait disabled:opacity-70"
    >
      {rowContent}
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="settings-list">
      <h2 className="sr-only">{title}</h2>
      <div>{children}</div>
    </section>
  );
}

function formatPlanLabel(value: string | null | undefined) {
  if (!value) return "";
  return value
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export default function SettingsHome() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isDark, toggleTheme } = useHomeMasterTheme();
  const { logout } = useAuth();
  const { t } = useLanguage();
  const { toast } = useToast();
  const [isDownloadingData, setIsDownloadingData] = useState(false);
  const isHomeMasterPreview = location.pathname.startsWith("/dev/home-master/");
  const profilePath = isHomeMasterPreview ? "/dev/home-master/profile" : "/onboarding/profile";
  const { data: billingStatus, isLoading: billingLoading } = useQuery<BillingStatus>({
    queryKey: ["/api/billing/status"],
    retry: false,
  });

  const planName = billingStatus?.plan?.name ?? formatPlanLabel(billingStatus?.tier);
  const isFreePlan = !billingStatus?.tier || billingStatus.tier === "free";
  const planBillingValue = billingLoading
    ? undefined
    : isFreePlan
      ? t("settings.home.rows.planBillingValue")
      : planName;
  const planBillingSub = billingLoading
    ? t("settings.home.rows.planBillingSubLoading", "Checking your plan...")
    : billingStatus?.status === "active" && !isFreePlan
      ? t("settings.home.rows.planBillingSubActive", "Subscription active")
      : billingStatus?.status === "trial" && (billingStatus.trial_days_remaining ?? 0) > 0
        ? t("settings.home.rows.planBillingSubTrial", "{{count}} trial days remaining").replace(
            "{{count}}",
            String(billingStatus.trial_days_remaining ?? 0),
          )
        : billingStatus?.status === "past_due"
          ? t("settings.home.rows.planBillingSubPastDue", "Payment needs attention")
          : t("settings.home.rows.planBillingSub");

  const handleSignOut = () => {
    logout();
    navigate("/login");
  };

  const openExternalLink = (url: string) => {
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) {
      window.location.href = url;
    }
  };

  const openSupportEmail = (subject: string, bodyIntro: string) => {
    const body = [
      bodyIntro,
      "",
      "Page:",
      window.location.href,
      "",
      "App version:",
      APP_VERSION,
      "",
      "Message:",
    ].join("\n");

    navigator.clipboard?.writeText(SUPPORT_EMAIL).catch(() => undefined);
    toast({
      title: t("settings.home.rows.supportEmailReady", "Opening email draft"),
      description: t("settings.home.rows.supportEmailCopied", "Support email copied: {{email}}").replace("{{email}}", SUPPORT_EMAIL),
    });
    window.setTimeout(() => {
      window.location.href = buildMailtoUrl(subject, body);
    }, 50);
  };

  const handleDownloadData = async () => {
    if (isDownloadingData) return;
    setIsDownloadingData(true);

    try {
      const response = await apiFetch("/api/profile/export");
      if (!response.ok) {
        const body = await response.clone().json().catch(() => null);
        const message = body?.detail
          ? `${body.error ?? "Export failed"}: ${body.detail}`
          : body?.error ?? `Export failed (${response.status})`;
        throw new Error(message);
      }

      const blob = await response.blob();
      const disposition = response.headers.get("Content-Disposition") ?? "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] ?? `vyva-data-export-${new Date().toISOString().slice(0, 10)}.json`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast({
        title: t("settings.home.rows.downloadDataStarted", "Your data export is downloading"),
        description: t("settings.home.rows.downloadDataStartedDesc", "VYVA started downloading your profile export."),
      });
    } catch (err) {
      toast({
        title: t("settings.home.rows.downloadDataError", "Could not download your data"),
        description: err instanceof Error ? err.message : undefined,
        variant: "destructive",
      });
    } finally {
      setIsDownloadingData(false);
    }
  };

  return (
    <CanonicalDetailFlowShell
      shellContract={SETTINGS_SHELL_CONTRACT}
      onBack={() => navigate(profilePath)}
      headerAction={<CanonicalVoiceButton label="Talk to VYVA" contextHint="Help me understand or change a VYVA setting." agentSlug="settings" />}
      shellTestId="settings-canonical-screen"
      contentTestId="settings-canonical-content"
    >
      <div data-testid="settings-home-grid" className="mx-auto grid w-full max-w-[760px] gap-3 pb-6 md:grid-cols-2 md:items-start">

        {!isHomeMasterPreview && <MemoryAccess>
          {(title, description) => (
            <div className="settings-list md:col-span-2">
              <Row icon={Bookmark} iconBg="#F1E8FF" iconColor="#6B21A8" title={title} sub={description}
                data-testid="button-settings-memories" onClick={() => navigate(memoriesPath)} />
            </div>
          )}
        </MemoryAccess>}
        <Section title="Notifications & support">
          <Row
            icon={Bell}
            iconBg="#EEF4FF"
            iconColor="#2563EB"
            title={t("settings.home.rows.notifications")}
            sub={t("settings.home.rows.notificationsSub")}
            onClick={() => navigate("/settings/notifications")}
          />
          <Row
            icon={CalendarClock}
            iconBg="#F5F0FF"
            iconColor="#6B21A8"
            title={t("meds.primary.reminders")}
            sub={t("settings.home.rows.scheduledSupportSub")}
            onClick={() => navigate("/settings/scheduled-support")}
            data-testid="button-settings-scheduled-support"
          />

          <Row
            icon={Bluetooth}
            iconBg="#ECFDF5"
            iconColor="#047857"
            title={t("settings.home.rows.healthDevices", "Health devices")}
            sub={t("settings.home.rows.healthDevicesSub", "Set up Bluetooth devices and capture options")}
            onClick={() => navigate("/settings/health-devices")}
            data-testid="button-settings-health-devices"
          />
          <Row
            icon={Handshake}
            iconBg="#F0FDFA"
            iconColor="#0F766E"
            title={t("settings.home.rows.trustedHelp", "Trusted Help")}
            sub={t("settings.home.rows.trustedHelpSub", "Providers, payment, family approvals")}
            onClick={() => navigate("/settings/trusted-help")}
            data-testid="button-settings-trusted-help"
          />
        </Section>

        <Section title={t("settings.home.sections.account")}>
          <Row
            icon={UserRound}
            iconBg="#F1E8FF"
            iconColor="#6B21A8"
            title={t("settings.home.rows.myAccount")}
            sub={t("settings.home.rows.myAccountSub")}
            onClick={() => navigate("/settings/account")}
            data-testid="button-settings-account"
          />
          <button type="button" role="switch" aria-checked={isDark} onClick={toggleTheme}
            data-testid="button-settings-dark-mode"
            className="flex min-h-[57px] w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-vyva-purple/5">
            <span className="grid size-9 shrink-0 place-items-center rounded-[14px] bg-[#F1E8FF] text-vyva-purple">
              <Moon size={20} aria-hidden />
            </span>
            <span className="flex-1 text-[17px] font-bold leading-tight">{t("settings.home.rows.darkMode", "Dark mode")}</span>
            <span aria-hidden className={`w-12 shrink-0 rounded-full p-1 ${isDark ? "bg-[#9B4CD9]" : "bg-[#82758F]"}`}>
              <span className={`block size-5 rounded-full bg-white motion-safe:transition-transform ${isDark ? "translate-x-5" : ""}`} />
            </span>
          </button>
          <Row
            icon={Lock}
            iconBg="#EEF8F2"
            iconColor="#0F766E"
            title={t("settings.home.rows.privacyConsent")}
            sub={t("settings.home.rows.privacyConsentSub")}
            onClick={() => navigate("/settings/privacy")}
          />
          <Row
            icon={Download}
            iconBg="#FFF7E8"
            iconColor="#C9890A"
            title={isDownloadingData ? t("settings.home.rows.downloadDataPreparing", "Preparing your data...") : t("settings.home.rows.downloadData")}
            sub={t("settings.home.rows.downloadDataSub")}
            onClick={handleDownloadData}
            disabled={isDownloadingData}
            data-testid="button-settings-download-data"
          />

          <Row
            icon={CreditCard}
            iconBg="#FFF1EF"
            iconColor="#E05B4B"
            title={t("settings.home.rows.planBilling")}
            sub={planBillingSub}
            value={planBillingValue}
            onClick={() => navigate("/settings/subscription")}
          />
        </Section>

        <details className="settings-list group">
          <summary className="flex min-h-[56px] cursor-pointer list-none items-center gap-2.5 px-3 text-[17px] font-bold">
            <span className="grid h-9 w-9 place-items-center rounded-[14px] bg-[#F1E8FF] text-[#6B21A8]"><Info size={20} /></span>
            {t("settings.home.sections.about")}
            <ChevronRight className="ml-auto shrink-0 opacity-60 transition-transform group-open:rotate-90" size={17} />
          </summary>
          <div>
            <Row
              icon={FileText}
              iconBg="#F7F2FF"
              iconColor="#7C3AED"
              title={t("settings.home.rows.termsOfService")}
              onClick={() => openExternalLink(TERMS_OF_SERVICE_URL)}
              data-testid="button-settings-terms-of-service"
            />
            <Row
              icon={Shield}
              iconBg="#EEF8F2"
              iconColor="#0F766E"
              title={t("settings.home.rows.privacyPolicy")}
              onClick={() => openExternalLink(PRIVACY_POLICY_URL)}
              data-testid="button-settings-privacy-policy"
            />
            <Row
              icon={MessageCircle}
              iconBg="#EEF4FF"
              iconColor="#2563EB"
              title={t("settings.home.rows.contactSupport")}
              onClick={() => openSupportEmail("VYVA support request", "Tell us what you need help with and we will get back to you.")}
              data-testid="button-settings-contact-support"
            />
            <Row
              icon={Star}
              iconBg="#FFF7E8"
              iconColor="#C9890A"
              title={t("settings.home.rows.sendFeedback")}
              onClick={() => openSupportEmail("VYVA app feedback", "Tell us what you liked, what felt confusing, or what you would improve.")}
              data-testid="button-settings-send-feedback"
            />
            <Row icon={Info} iconBg="#F5F5F4" iconColor="#57534E" title={t("settings.home.rows.appVersion")} value={APP_VERSION} />
          </div>
        </details>

        <Section title={t("settings.home.sections.dangerZone")}>
          <Row
            icon={LogOut}
            iconBg="#FFF1F2"
            iconColor="#6B21A8"
            title={t("settings.home.rows.signOut")}
            onClick={handleSignOut}
            data-testid="button-settings-sign-out"
          />
          <Row
            icon={Trash2}
            iconBg="#FFF1F2"
            iconColor="#B0355A"
            title={t("settings.home.rows.deleteAccount")}
            sub={t("settings.home.rows.deleteAccountSub")}
            danger
            onClick={() => openSupportEmail(
              t("settings.home.rows.deleteAccountRequestSubject", "VYVA account deletion request"),
              t("settings.home.rows.deleteAccountRequestBody", "Please help me delete my VYVA account and all associated data. I understand this is permanent and cannot be undone."),
            )}
            data-testid="button-settings-delete-account"
          />
        </Section>
      </div>
    </CanonicalDetailFlowShell>
  );
}
