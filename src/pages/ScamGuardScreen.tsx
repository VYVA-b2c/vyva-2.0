import { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ShieldCheck,
  Headset,
  Camera,
  Phone,
  X,
  Clock,
  Trash2,
  History,
  CheckCircle,
  AlertTriangle,
  ShieldAlert,
  Mic,
  FileText,
  ChevronDown,
  ChevronUp,
  Loader2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { apiFetch, queryClient } from "@/lib/queryClient";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { useVyvaVoice, useTtsReadout } from "@/hooks/useVyvaVoice";
import VoiceActionFulfillmentPanel from "@/components/VoiceActionFulfillmentPanel";
import ShowVyvaChooser from "@/components/ShowVyvaChooser";
import ShowVyvaCaptureCoach from "@/components/ShowVyvaCaptureCoach";
import ShowVyvaLiveCamera, { supportsShowVyvaLiveCamera } from "@/components/ShowVyvaLiveCamera";
import ShowVyvaFollowUpPanel from "@/components/ShowVyvaFollowUpPanel";
import ShowVyvaPastedReviewResult from "@/components/ShowVyvaPastedReviewResult";
import ShowVyvaResultCard from "@/components/ShowVyvaResultCard";
import ShowVyvaReviewHistory from "@/components/ShowVyvaReviewHistory";
import { saveShowVyvaActionExecutionPlan } from "@/lib/showVyvaActionExecutorClient";
import { markShowVyvaReviewHistoryActionSaved } from "@/lib/showVyvaReviewHistory";
import {
  prepareShowVyvaEvidenceFile,
  reviewShowVyvaVisualEvidence,
  type ShowVyvaPreparedEvidence,
} from "@/lib/showVyvaEvidence";
import { useVoiceActionFulfillment } from "@/hooks/useVoiceActionFulfillment";
import { useProfile } from "@/contexts/ProfileContext";
import { useLanguage } from "@/i18n";
import { sanitizePhoneHref } from "@/lib/emergencyContacts";
import { CONCIERGE_FLOW_REFERENCES } from "../../shared/conciergeFlowRegistry";
import { languageText } from "../../shared/language";
import {
  SHOW_VYVA_USE_CASE_IDS,
  type ShowVyvaCaptureSource,
  type ShowVyvaPastePayload,
  type ShowVyvaUseCaseId,
} from "../../shared/showVyvaFlow";
import { normalizeScamRiskLevel } from "../../shared/checkLevels";
import { showVyvaReviewContractFromScamResult, type ShowVyvaReviewContract } from "../../shared/showVyvaReviewContract";
import type { ShowVyvaFollowUpAction } from "../../shared/showVyvaFollowUp";
import { buildShowVyvaActionExecutionPlan } from "../../shared/showVyvaActionExecutor";
import { buildWorkflowReceiptMoment } from "../../shared/workflowReceiptMoments";

type ScamCheck = {
  id: string;
  risk_level: string;
  result_title: string;
  explanation: string;
  steps: string[];
  image_data?: string | null;
  checked_at: string;
};

type ScamCheckResult = {
  riskLevel: string;
  resultTitle: string;
  explanation: string;
  steps: string[];
  isFallback?: boolean;
};

export type ScamGuardActionContext = {
  riskLevel: string;
  resultTitle: string;
  explanation: string;
  steps: string[];
};

type ShowVyvaFileReviewInput = {
  useCaseId: ShowVyvaUseCaseId;
  source: Extract<ShowVyvaCaptureSource, "camera" | "upload">;
  fileName?: string | null;
  mimeType?: string | null;
  question?: string;
};

type ScamGuardConciergeState = {
  conciergePrefill: {
    kind: "task";
    source: "scam_guard";
    message: string;
  };
};

const RISK_COLORS: Record<string, { bg: string; text: string; border: string; icon: typeof CheckCircle }> = {
  safe:       { bg: "#DCFCE7", text: "#15803D", border: "#A7F3D0", icon: CheckCircle  },
  suspicious: { bg: "#FEF9C3", text: "#A16207", border: "#FDE68A", icon: AlertTriangle },
  scam:       { bg: "#FEE2E2", text: "#B91C1C", border: "#FECACA", icon: ShieldAlert   },
  unknown:    { bg: "#F1F5F9", text: "#475569", border: "#CBD5E1", icon: AlertTriangle },
};

function getRiskColors(level: string) {
  return RISK_COLORS[normalizeScamRiskLevel(level).toLowerCase()];
}

function riskLabelKey(level: string): string {
  return `scamGuard.riskLabel.${normalizeScamRiskLevel(level).toLowerCase()}`;
}

export function scamGuardContextSummary(context: ScamGuardActionContext) {
  const steps = context.steps.filter(Boolean).slice(0, 4);
  return [
    `Risk: ${context.riskLevel || "unknown"}`,
    `Result: ${context.resultTitle || "Scam check"}`,
    context.explanation ? `Assessment: ${context.explanation}` : "",
    steps.length ? `Recommended steps: ${steps.join(" | ")}` : "",
  ].filter(Boolean).join("\n");
}

export function scamGuardConciergeState(context: ScamGuardActionContext, language = "en"): ScamGuardConciergeState {
  const intro = languageText(language, {
    es: "Ayudame a gestionar este mensaje, llamada o documento sospechoso de forma segura. No envies nada ni contactes con nadie sin confirmarmelo primero.",
    en: "Please help me handle this suspicious message, call, or document safely. Do not send anything or contact anyone without confirming with me first.",
    fr: "Aide-moi a gerer ce message, cet appel ou ce document suspect en toute securite. N'envoie rien et ne contacte personne sans ma confirmation.",
    de: "Hilf mir, diese verdaechtige Nachricht, diesen Anruf oder dieses Dokument sicher zu bearbeiten. Sende nichts und kontaktiere niemanden ohne meine Bestaetigung.",
    it: "Aiutami a gestire in sicurezza questo messaggio, chiamata o documento sospetto. Non inviare nulla e non contattare nessuno senza la mia conferma.",
    pt: "Ajude-me a lidar com esta mensagem, chamada ou documento suspeito com seguranca. Nao envie nada nem contacte ninguem sem a minha confirmacao.",
  });

  return {
    conciergePrefill: {
      kind: "task",
      source: "scam_guard",
      message: `${intro}\n\n${scamGuardContextSummary(context)}`,
    },
  };
}

function scamCheckToActionContext(check: ScamCheck): ScamGuardActionContext {
  return {
    riskLevel: check.risk_level,
    resultTitle: check.result_title,
    explanation: check.explanation,
    steps: check.steps,
  };
}

function resultToActionContext(result: ScamCheckResult): ScamGuardActionContext {
  return {
    riskLevel: result.riskLevel,
    resultTitle: result.resultTitle,
    explanation: result.explanation,
    steps: result.steps,
  };
}

function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const MAX = 1024;
      let { width, height } = img;
      if (width > MAX || height > MAX) {
        if (width > height) { height = Math.round((height * MAX) / width); width = MAX; }
        else { width = Math.round((width * MAX) / height); height = MAX; }
      }
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("no canvas ctx"));
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL("image/jpeg", 0.75));
    };
    img.onerror = reject;
    img.src = url;
  });
}

async function renderPdfFirstPage(file: File): Promise<string> {
  const pdfjsLib = await import("pdfjs-dist");
  pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 1.5 });
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(viewport.width, 1024);
  canvas.height = Math.round(viewport.height * (canvas.width / viewport.width));
  const scale = canvas.width / viewport.width;
  const scaledViewport = page.getViewport({ scale: 1.5 * scale });
  const ctx = canvas.getContext("2d")!;
  await page.render({ canvas, canvasContext: ctx, viewport: scaledViewport }).promise;
  return canvas.toDataURL("image/jpeg", 0.85);
}

async function processFile(file: File): Promise<string> {
  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
    return renderPdfFirstPage(file);
  }
  if (file.type.startsWith("image/")) {
    return compressImage(file);
  }
  throw new Error("unsupported file type");
}

const SCAM_CALL_SYSTEM_PROMPT =
  "Hi, I'm VYVA — your scam protection companion. I'm now active and ready to help you handle this suspicious call safely. You can ask me: 'Is this a scam?', 'What should I say?', 'Should I hang up?', or 'What information should I never share?'. I'll guide you step by step. You are safe — just stay calm and ask me anything.";

type ScamGuardActionButtonsProps = {
  context: ScamGuardActionContext;
  trustedContactName?: string;
  trustedContactPhone?: string;
  trustedContactHref?: string;
  isCallActive?: boolean;
  onOpenConcierge: (context: ScamGuardActionContext) => void;
  onStartGuidance: () => void;
  onAddTrustedContact: () => void;
  compact?: boolean;
  testIdSuffix: string;
};

export function ScamGuardActionButtons({
  context,
  trustedContactName,
  trustedContactPhone,
  trustedContactHref,
  isCallActive,
  onOpenConcierge,
  onStartGuidance,
  onAddTrustedContact,
  compact = false,
  testIdSuffix,
}: ScamGuardActionButtonsProps) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { toast } = useToast();
  const contactName = trustedContactName?.trim() || t("scamGuard.actions.trustedFallback", "trusted person");
  const reviewContract = showVyvaReviewContractFromScamResult({
    useCaseId: SHOW_VYVA_USE_CASE_IDS.scamCheck,
    source: "upload",
  }, context);
  const actions = reviewContract.followUpActions.map((action) => {
    if (action.id !== "call_trusted_contact") return action;
    if (trustedContactHref) {
      return {
        ...action,
        label: t("scamGuard.actions.callTrusted", "Call {{name}}", { name: contactName }),
        detail: t("scamGuard.actions.callTrustedSub", "Ask someone you trust."),
      };
    }
    return {
      ...action,
      label: t("scamGuard.actions.addTrusted", "Add trusted person"),
      detail: t("scamGuard.actions.addTrustedSub", "Save someone to call."),
    };
  });

  return (
    <div
      data-testid={`scam-service-actions-${testIdSuffix}`}
      className={compact ? "mt-3 border-t border-[#EDE5DB] pt-3" : "mt-4"}
    >
      <ShowVyvaFollowUpPanel
        context="scam"
        testIdSuffix={testIdSuffix}
        title={t("showVyva.followUp.title.scam", "Next scam-safe step")}
        subtitle={t("showVyva.followUp.subtitle.scam", "Check before you reply, pay, call back, or share anything.")}
        confirmation={t("showVyva.contract.finalConfirmation", reviewContract.finalConfirmationRule)}
        actions={actions}
        onSelect={(action) => {
          if (action.id === "call_trusted_contact") {
            if (!trustedContactHref) {
              onAddTrustedContact();
              return;
            }
          }
          const plan = buildShowVyvaActionExecutionPlan({
            contract: reviewContract,
            action,
            language,
            sourceRoute: "/scam-guard",
            target: action.id === "call_trusted_contact"
              ? { name: contactName, phone: trustedContactPhone ?? trustedContactHref?.replace(/^tel:/, ""), relationship: "trusted_contact" }
              : undefined,
          });
          void saveShowVyvaActionExecutionPlan(plan)
            .then(async () => {
              const preparedReceipt = buildWorkflowReceiptMoment({
                workflowReference: CONCIERGE_FLOW_REFERENCES.scamCheck,
                status: "prepared",
                capturedSummary: t("showVyva.executor.saved", "Saved. Continue in Concierge when you are ready."),
                locale: language === "es" ? "es" : "en",
              });
              await queryClient.invalidateQueries({ queryKey: ["/api/concierge/actions/pending"] });
              toast({ title: preparedReceipt.title, description: preparedReceipt.message });
              onOpenConcierge(context);
            })
            .catch(() => {
              toast({ description: t("showVyva.executor.error", "I could not save that step. Please try again.") });
            });
        }}
      />
    </div>
  );
}

const FullScreenModal = ({
  check,
  onClose,
  t,
}: {
  check: ScamCheck;
  onClose: () => void;
  t: (key: string, fallback?: string) => string;
}) => {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  const colors = getRiskColors(check.risk_level);
  const modalDate = new Date(check.checked_at).toLocaleString(undefined, {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });

  return (
    <div
      data-testid="modal-scam-check-fullscreen"
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex flex-col"
      style={{ background: "rgba(0,0,0,0.88)" }}
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between px-[18px] py-[14px] flex-shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-[8px]">
          <span
            data-testid="text-modal-scam-risk"
            className="font-body text-[12px] font-semibold px-[10px] py-[3px] rounded-full"
            style={{ background: colors.bg, color: colors.text }}
          >
            {t(riskLabelKey(check.risk_level), check.risk_level)}
          </span>
          <p className="font-body text-[14px] font-semibold text-white">
            {check.result_title}
          </p>
        </div>
        <button
          data-testid="button-close-fullscreen-scam"
          onClick={onClose}
          aria-label={t("common.close", "Close")}
          className="p-[8px] rounded-full transition-colors hover:bg-white/20 active:scale-95"
        >
          <X size={20} color="#fff" />
        </button>
      </div>

      <div
        className="flex-1 flex items-center justify-center px-[18px] min-h-0"
        onClick={(e) => e.stopPropagation()}
      >
        {check.image_data ? (
          <img
            data-testid="img-modal-scam-full"
            src={check.image_data}
            alt={check.result_title}
            className="max-w-full max-h-full rounded-[16px] object-contain"
            style={{ boxShadow: "0 8px 40px rgba(0,0,0,0.5)" }}
          />
        ) : (
          <div
            className="w-[96px] h-[96px] rounded-[24px] flex items-center justify-center"
            style={{ background: "rgba(255,255,255,0.12)" }}
          >
            <FileText size={40} color="rgba(255,255,255,0.6)" />
          </div>
        )}
      </div>

      <div
        data-testid="section-modal-scam-advice"
        className="flex-shrink-0 rounded-t-[24px] px-[20px] pt-[18px] pb-[28px]"
        style={{ background: "#FFFFFF" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-[6px] mb-[10px]">
          <Clock size={12} style={{ color: "#9CA3AF" }} />
          <p className="font-body text-[12px]" style={{ color: "#9CA3AF" }}>{modalDate}</p>
        </div>
        <p className="font-body text-[11px] font-semibold uppercase tracking-wide mb-[6px]" style={{ color: "#7C3AED" }}>
          {t("scamGuard.explanation", "Assessment")}
        </p>
        <p data-testid="text-modal-scam-explanation" className="font-body text-[14px] text-vyva-text-1 leading-snug mb-[12px]">
          {check.explanation}
        </p>
        {check.steps.length > 0 && (
          <>
            <p className="font-body text-[11px] font-semibold uppercase tracking-wide mb-[6px]" style={{ color: "#7C3AED" }}>
              {t("scamGuard.steps", "What to do")}
            </p>
            <ol className="space-y-[6px]">
              {check.steps.map((step, i) => (
                <li key={i} className="flex items-start gap-[8px]">
                  <span
                    className="font-body text-[11px] font-bold w-[18px] h-[18px] rounded-full flex items-center justify-center flex-shrink-0 mt-[1px]"
                    style={{ background: colors.bg, color: colors.text }}
                  >
                    {i + 1}
                  </span>
                  <span className="font-body text-[13px] text-vyva-text-1">{step}</span>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
};

const ScamGuardScreen = () => {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { toast } = useToast();
  const navigate = useNavigate();
  const { profile } = useProfile();

  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<ScamCheckResult | null>(null);
  const [showVyvaPasteReview, setShowVyvaPasteReview] = useState<ShowVyvaPastePayload | null>(null);
  const [showVyvaEvidenceReview, setShowVyvaEvidenceReview] = useState<ShowVyvaReviewContract | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [fullScreenCheck, setFullScreenCheck] = useState<ScamCheck | null>(null);
  const [scamCaptureSource, setScamCaptureSource] = useState<Extract<ShowVyvaCaptureSource, "camera" | "upload">>("camera");
  const [scamCaptureDraft, setScamCaptureDraft] = useState<ShowVyvaPreparedEvidence | null>(null);
  const [scamCapturePreparing, setScamCapturePreparing] = useState(false);
  const [scamLiveCameraOpen, setScamLiveCameraOpen] = useState(false);
  const [scamReviewInput, setScamReviewInput] = useState<ShowVyvaFileReviewInput>({
    useCaseId: SHOW_VYVA_USE_CASE_IDS.scamCheck,
    source: "camera",
  });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { startVoice, stopVoice, status, isConnecting } = useVyvaVoice();
  const isCallActive = status === "connected";
  const {
    action: scamVoiceAction,
    isActiveActionAccepted,
    acceptActiveAction,
    completeActiveAction,
    payloadValue: scamPayloadValue,
  } = useVoiceActionFulfillment({
    domain: "safety",
    actionTypes: ["safety.scam_support"],
  });
  const scamMessageSource = scamPayloadValue("message_source");
  const scamRequestedAction = scamPayloadValue("requested_action");
  const scamRiskDetail = scamPayloadValue("risk_detail");

  const { speakText, stopTts, isTtsSpeaking } = useTtsReadout();
  const trustedContactName = profile?.caregiverName?.trim() || "";
  const trustedContactHref = sanitizePhoneHref(profile?.caregiverContact);

  useEffect(() => {
    if (!result) return;
    const riskLabel = t(riskLabelKey(result.riskLevel), result.riskLevel);
    const firstStep = result.steps[0] ?? "";
    const summary = firstStep
      ? `${riskLabel}. ${result.resultTitle}. ${t("scamGuard.ttsStepIntro", "First step")}: ${firstStep}`
      : `${riskLabel}. ${result.resultTitle}.`;
    speakText(summary, language);
    return () => stopTts();
  }, [result, t, language, speakText, stopTts]);

  const { data: pastChecks = [], isLoading: historyLoading } = useQuery<ScamCheck[]>({
    queryKey: ["/api/scam-check"],
    retry: false,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/scam-check/${id}`, { method: "DELETE" }).then((r) => {
        if (!r.ok) throw new Error("Delete failed");
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/scam-check"] });
      toast({ description: t("scamGuard.deleted", "Check deleted") });
    },
  });

  const prepareScamCaptureFile = (file: File) => {
    stopTts();
    const reviewInput = {
      ...scamReviewInput,
      fileName: file.name,
      mimeType: file.type,
    };
    setScamReviewInput(reviewInput);
    setScamCapturePreparing(true);

    prepareShowVyvaEvidenceFile(file)
      .then((evidence) => setScamCaptureDraft(evidence))
      .catch((error) => {
        console.error("[show-vyva-capture] error:", error);
        toast({ description: t("showVyva.capture.error", "I could not prepare that item. Please try another photo or file.") });
      })
      .finally(() => setScamCapturePreparing(false));
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    prepareScamCaptureFile(file);
  };

  const openScamNativePicker = (source: Extract<ShowVyvaCaptureSource, "camera" | "upload">) => {
    setScamLiveCameraOpen(false);
    setScamCaptureSource(source);
    setScamReviewInput((current) => ({ ...current, source }));
    window.setTimeout(() => fileInputRef.current?.click(), 0);
  };

  const retakeScamCapture = () => {
    setScamCaptureDraft(null);
    if (scamReviewInput.source === "camera" && supportsShowVyvaLiveCamera()) {
      setScamLiveCameraOpen(true);
      return;
    }
    openScamNativePicker(scamReviewInput.source);
  };

  const submitScamEvidence = async (evidence: ShowVyvaPreparedEvidence) => {
    const reviewInput = {
      ...scamReviewInput,
      fileName: evidence.fileName,
      mimeType: evidence.mimeType,
    };
    setScamReviewInput(reviewInput);
    setScamCaptureDraft(null);
    setShowVyvaPasteReview(null);
    setShowVyvaEvidenceReview(null);
    setResult(null);
    setAnalyzing(true);

    const errorFallback: ScamCheckResult = {
      riskLevel: "Unknown",
      resultTitle: t("scamGuard.errorTitle", "Analysis Unavailable"),
      explanation: t("scamGuard.errorExplanation", "We could not analyse this document. If you are concerned, do not share personal information and call 0808 250 5050 (free UK scam helpline)."),
      steps: [
        t("scamGuard.errorStep1", "Do not share personal or financial information."),
        t("scamGuard.errorStep2", "Ask a trusted person to review it."),
        t("scamGuard.errorStep3", "Call the free scam helpline: 0808 250 5050."),
      ],
    };

    try {
      if (reviewInput.useCaseId !== SHOW_VYVA_USE_CASE_IDS.scamCheck) {
        const contract = await reviewShowVyvaVisualEvidence({
          image: evidence.dataUrl,
          language,
          useCaseId: reviewInput.useCaseId,
          source: reviewInput.source,
          question: reviewInput.question,
          fileName: evidence.fileName,
          mimeType: evidence.mimeType,
        });
        setShowVyvaEvidenceReview(contract);
        return;
      }
      const res = await apiFetch("/api/scam-check", {
        method: "POST",
        body: JSON.stringify({ image: evidence.dataUrl, language, fileType: evidence.kind, question: reviewInput.question }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json() as ScamCheckResult;
      if (data.isFallback) {
        setResult(errorFallback);
      } else {
        setResult(data);
        queryClient.invalidateQueries({ queryKey: ["/api/scam-check"] });
      }
    } catch {
      setResult(errorFallback);
    } finally {
      setAnalyzing(false);
    }
  };

  const openScamFilePicker = (
    source: Extract<ShowVyvaCaptureSource, "camera" | "upload">,
    useCaseId: ShowVyvaUseCaseId = SHOW_VYVA_USE_CASE_IDS.scamCheck,
    question = "",
  ) => {
    setScamCaptureSource(source);
    setScamReviewInput({
      useCaseId,
      source,
      fileName: null,
      mimeType: null,
      question,
    });
    if (source === "camera" && supportsShowVyvaLiveCamera()) {
      setScamLiveCameraOpen(true);
      return;
    }
    window.setTimeout(() => fileInputRef.current?.click(), 0);
  };

  const openPastedScamReview = (payload: ShowVyvaPastePayload) => {
    stopTts();
    setResult(null);
    setShowVyvaEvidenceReview(null);
    setShowVyvaPasteReview(payload);
  };

  const handleCallCompanion = () => {
    if (isCallActive) {
      stopVoice();
    } else {
      startVoice(
        "scam call safety guidance",
        SCAM_CALL_SYSTEM_PROMPT
      );
    }
  };

  const openScamConcierge = (context: ScamGuardActionContext) => {
    navigate("/concierge", { state: scamGuardConciergeState(context, language) });
  };

  const openTrustedContactSetup = () => {
    navigate("/onboarding/profile/care-team");
  };

  const scamContextFromContract = (contract: ShowVyvaReviewContract): ScamGuardActionContext => ({
    riskLevel: contract.riskLevel,
    resultTitle: contract.concernSummary,
    explanation: contract.noticed.join(" "),
    steps: contract.safeNextSteps,
  });

  const handleScamReviewAction = (
    action: ShowVyvaFollowUpAction,
    reviewContract: ShowVyvaReviewContract,
    reviewContext: ScamGuardActionContext = scamContextFromContract(reviewContract),
  ) => {
    if (action.id === "call_trusted_contact" && !trustedContactHref) {
      openTrustedContactSetup();
      return;
    }
    const contactName = trustedContactName?.trim() || t("scamGuard.actions.trustedFallback", "trusted person");
    const plan = buildShowVyvaActionExecutionPlan({
      contract: reviewContract,
      action,
      language,
      sourceRoute: "/scam-guard",
      target: action.id === "call_trusted_contact"
        ? { name: contactName, phone: profile?.caregiverContact ?? trustedContactHref?.replace(/^tel:/, ""), relationship: "trusted_contact" }
        : undefined,
    });
    void saveShowVyvaActionExecutionPlan(plan)
      .then(async () => {
        const preparedReceipt = buildWorkflowReceiptMoment({
          workflowReference: CONCIERGE_FLOW_REFERENCES.scamCheck,
          status: "prepared",
          capturedSummary: t("showVyva.executor.saved", "Saved. Continue in Concierge when you are ready."),
          locale: language === "es" ? "es" : "en",
        });
        markShowVyvaReviewHistoryActionSaved(reviewContract, action, plan.targetRoute);
        await queryClient.invalidateQueries({ queryKey: ["/api/concierge/actions/pending"] });
        toast({ title: preparedReceipt.title, description: preparedReceipt.message });
        setShowVyvaPasteReview(null);
        setShowVyvaEvidenceReview(null);
        if (reviewContract.followUpContext === "scam") {
          openScamConcierge(reviewContext);
        } else {
          navigate(plan.targetRoute);
        }
      })
      .catch(() => {
        toast({ description: t("showVyva.executor.error", "I could not save that step. Please try again.") });
      });
  };

  const cardStyle = {
    background: "#FFFFFF",
    borderRadius: "20px",
    border: "1px solid #EDE5DB",
    overflow: "hidden",
  } as const;

  return (
    <>
      {fullScreenCheck && (
        <FullScreenModal
          check={fullScreenCheck}
          onClose={() => setFullScreenCheck(null)}
          t={(key, fallback) => t(key, { defaultValue: fallback ?? key })}
        />
      )}

      <div className="px-[22px] pb-6">
        {/* Header */}
        <div className="flex items-center gap-3 pt-2 mb-[18px]">
          <div
            className="w-[44px] h-[44px] rounded-[16px] flex items-center justify-center flex-shrink-0"
            style={{ background: "linear-gradient(135deg, #6B21A8 0%, #9333EA 100%)" }}
          >
            <Headset size={22} className="text-white" />
          </div>
          <div>
            <h1 className="font-display italic font-normal text-[22px] text-vyva-text-1 leading-tight">
              {t("scamGuard.headline", "Concierge")}
            </h1>
            <p className="font-body text-[13px] text-vyva-text-2">
              {t("scamGuard.subtitle", "Get real-time help with suspicious calls and documents")}
            </p>
          </div>
        </div>

        <VoiceActionFulfillmentPanel
          domain="safety"
          actionTypes={["safety.scam_support"]}
          title={t("scamGuard.voiceContextTitle", "Scam context ready")}
          description={t("scamGuard.voiceContextSub", "VYVA can focus on the source, requested action, and risk detail without asking for private banking information.")}
          className="mb-[14px]"
        />

        {scamVoiceAction && (
          <section
            className="mb-[14px] rounded-[22px] border border-amber-200 bg-[#FFFBEB] p-4"
            style={{ boxShadow: "0 12px 30px rgba(201,137,10,0.10)" }}
            data-testid="panel-voice-scam-confirmation"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-[16px] bg-white text-[#A16207]">
                <ShieldAlert size={21} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-body text-[12px] font-extrabold uppercase tracking-[0.08em] text-[#A16207]">
                  {t("scamGuard.voiceConfirmTitle", "Scam safety step")}
                </p>
                <h2 className="mt-1 font-body text-[17px] font-extrabold leading-tight text-vyva-text-1">
                  {isActiveActionAccepted
                    ? t("scamGuard.voiceConfirmed", "Safe actions unlocked")
                    : t("scamGuard.voiceNeedsConfirm", "Confirm before taking action")}
                </h2>
                <p className="mt-1 font-body text-[14px] leading-[1.45] text-vyva-text-2">
                  {t("scamGuard.voiceConfirmSub", "VYVA can guide the conversation, but sharing, calling, or acting on a request needs a tap first.")}
                </p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {scamMessageSource && (
                <span className="rounded-full bg-white px-3 py-1.5 font-body text-[12px] font-bold text-[#A16207]">
                  Source: {scamMessageSource}
                </span>
              )}
              {scamRequestedAction && (
                <span className="rounded-full bg-white px-3 py-1.5 font-body text-[12px] font-bold text-vyva-text-2">
                  Request: {scamRequestedAction}
                </span>
              )}
              {scamRiskDetail && (
                <span className="rounded-full bg-white px-3 py-1.5 font-body text-[12px] font-bold text-vyva-text-2">
                  Detail: {scamRiskDetail}
                </span>
              )}
            </div>
            {!isActiveActionAccepted ? (
              <button
                type="button"
                onClick={() => acceptActiveAction({
                  source: "scam_guard_confirm_safe_action",
                  message_source: scamMessageSource,
                  requested_action: scamRequestedAction,
                })}
                className="mt-4 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#A16207] px-4 font-body text-[15px] font-bold text-white transition active:scale-[0.98]"
              >
                <CheckCircle size={18} />
                {t("scamGuard.confirmSafeStep", "Confirm safe step")}
              </button>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={handleCallCompanion}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-[#6B21A8] px-4 font-body text-[14px] font-bold text-white transition active:scale-[0.98]"
                >
                  <Phone size={17} />
                  {isCallActive ? t("voiceHero.endCall", "Pause listening") : t("scamGuard.callCompanion", "Call VYVA")}
                </button>
                <button
                  type="button"
                  onClick={() => openScamFilePicker("camera")}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full border border-amber-200 bg-white px-4 font-body text-[14px] font-bold text-[#A16207] transition active:scale-[0.98]"
                >
                  <Camera size={17} />
                  {t("scamGuard.scanNow", "Scan")}
                </button>
                <button
                  type="button"
                  onClick={() => completeActiveAction({
                    metadata: {
                      source: "scam_guard_safe_done",
                      message_source: scamMessageSource,
                      requested_action: scamRequestedAction,
                    },
                  })}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full border border-emerald-200 bg-white px-4 font-body text-[14px] font-bold text-emerald-700 transition active:scale-[0.98]"
                >
                  <CheckCircle size={17} />
                  {t("scamGuard.safeDone", "Done")}
                </button>
              </div>
            )}
          </section>
        )}

        {/* Call Companion hero card */}
        <div
          className="mb-[14px] rounded-[20px] p-[20px]"
          style={{
            background: "linear-gradient(135deg, #3B0764 0%, #6B21A8 60%, #9333EA 100%)",
            boxShadow: "0 4px 20px rgba(107,33,168,0.30)",
          }}
        >
          <div className="flex items-center gap-3 mb-[14px]">
            <div
              className="w-[44px] h-[44px] rounded-[14px] flex items-center justify-center flex-shrink-0"
              style={{ background: "rgba(255,255,255,0.18)" }}
            >
              <Phone size={20} className="text-white" />
            </div>
            <div>
              <p className="font-body text-[16px] font-semibold text-white leading-tight">
                {t("scamGuard.callCompanionTitle", "Call Companion")}
              </p>
              <p className="font-body text-[12px]" style={{ color: "rgba(255,255,255,0.72)" }}>
                {t("scamGuard.callCompanionSubtitle", "Get live guidance during a suspicious call")}
              </p>
            </div>
          </div>
          <p className="font-body text-[13px] mb-[14px]" style={{ color: "rgba(255,255,255,0.80)" }}>
            {t("scamGuard.callCompanionDesc", "Start VYVA on your phone while taking a suspicious call. Ask VYVA what to say, what to watch out for, and whether to hang up.")}
          </p>
          <button
            data-testid="button-call-companion"
            onClick={handleCallCompanion}
            disabled={isConnecting}
            className="w-full flex items-center justify-center gap-2 rounded-full py-[13px] font-body text-[15px] font-semibold transition-all active:scale-[0.97] disabled:opacity-50"
            style={{
              background: isCallActive ? "rgba(52,211,153,0.25)" : "rgba(255,255,255,0.95)",
              color: isCallActive ? "#34D399" : "#6B21A8",
              border: isCallActive ? "1px solid rgba(52,211,153,0.5)" : "none",
            }}
          >
            {isConnecting ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <Mic size={18} />
            )}
            {isCallActive
              ? t("scamGuard.callCompanionEnd", "Pause guidance")
              : isConnecting
              ? t("scamGuard.callCompanionConnecting", "Connecting…")
              : t("scamGuard.callCompanionStart", "Start Call Companion")}
          </button>
        </div>

        {/* Scan a Document card */}
        <div style={cardStyle} className="mb-[14px]">
          <div
            className="px-[18px] py-[13px] flex items-center gap-3"
            style={{ background: "#F5EFE4", borderBottom: "1px solid #EDE5DB" }}
          >
            <div
              className="w-[36px] h-[36px] rounded-[12px] flex items-center justify-center flex-shrink-0"
              style={{ background: "#EDE9FE" }}
            >
              <Camera size={18} style={{ color: "#6B21A8" }} />
            </div>
            <div className="flex-1">
              <p className="font-body text-[14px] font-semibold text-vyva-text-1">
                {t("showVyva.title", "Show VYVA")}
              </p>
              <p className="font-body text-[12px] text-vyva-text-2">
                {t("showVyva.scamSubtitle", "Show a message, link, document, number, or company concern.")}
              </p>
            </div>
          </div>

          <div className="p-[18px]">
            <ShowVyvaChooser
              title={t("showVyva.scamTitle", "Show VYVA")}
              subtitle={t("showVyva.scamChooserSubtitle", "Camera, upload, or paste. VYVA checks safely before any next step.")}
              defaultUseCaseId={SHOW_VYVA_USE_CASE_IDS.scamCheck}
              useCaseIds={[
                SHOW_VYVA_USE_CASE_IDS.scamCheck,
                SHOW_VYVA_USE_CASE_IDS.documentHelp,
                SHOW_VYVA_USE_CASE_IDS.providerOrDeal,
              ]}
              busy={analyzing || scamCapturePreparing}
              onChooseFileSource={(source, useCase, question) => openScamFilePicker(source, useCase.id, question)}
              onPaste={(payload) => openPastedScamReview(payload)}
            />
            <ShowVyvaReviewHistory
              className="mt-[14px]"
              onResume={(item) => navigate(item.resumeRoute)}
            />

            {analyzing && (
              <div
                data-testid="section-scam-analyzing"
                className="mt-[14px] rounded-[14px] p-[20px] flex flex-col items-center gap-3 mb-[14px]"
                style={{ background: "#F5F3FF" }}
              >
                <div
                  className="w-[48px] h-[48px] rounded-full flex items-center justify-center animate-pulse"
                  style={{ background: "#EDE9FE" }}
                >
                  <ShieldCheck size={22} style={{ color: "#6B21A8" }} />
                </div>
                <p className="font-body text-[14px] font-medium text-center" style={{ color: "#6B21A8" }}>
                  {t("scamGuard.analyzing", "Checking for scam indicators…")}
                </p>
              </div>
            )}

            {showVyvaPasteReview && (
              <ShowVyvaPastedReviewResult
                payload={showVyvaPasteReview}
                testIdSuffix="scam-pasted"
                onActionSelect={handleScamReviewAction}
                onClose={() => setShowVyvaPasteReview(null)}
              />
            )}

            {showVyvaEvidenceReview && !analyzing && (
              <div className="mt-[14px]">
                <ShowVyvaResultCard
                  contract={showVyvaEvidenceReview}
                  testIdSuffix="scam-visual-evidence"
                  headerAction={(
                    <button
                      type="button"
                      data-testid="button-close-scam-visual-evidence"
                      onClick={() => setShowVyvaEvidenceReview(null)}
                      className="flex h-10 w-10 items-center justify-center rounded-full border border-[#EDE5DB] bg-white text-vyva-text-2"
                      aria-label={t("showVyva.closeReview", "Close review")}
                    >
                      <X size={18} aria-hidden="true" />
                    </button>
                  )}
                  onActionSelect={handleScamReviewAction}
                />
              </div>
            )}

            {result && !analyzing && (() => {
              const rc = getRiskColors(result.riskLevel);
              const reviewContext = resultToActionContext(result);
              const reviewContract = showVyvaReviewContractFromScamResult({
                useCaseId: scamReviewInput.useCaseId,
                source: scamReviewInput.source,
                fileName: scamReviewInput.fileName,
                mimeType: scamReviewInput.mimeType,
              }, reviewContext);
              const isScamReview = reviewContract.followUpContext === "scam";
              const contactName = trustedContactName?.trim() || t("scamGuard.actions.trustedFallback", "trusted person");
              const resultActions = reviewContract.followUpActions.map((action) => {
                if (action.id !== "call_trusted_contact") return action;
                if (trustedContactHref) {
                  return {
                    ...action,
                    label: t("scamGuard.actions.callTrusted", "Call {{name}}", { name: contactName }),
                    detail: t("scamGuard.actions.callTrustedSub", "Ask someone you trust."),
                  };
                }
                return {
                  ...action,
                  label: t("scamGuard.actions.addTrusted", "Add trusted person"),
                  detail: t("scamGuard.actions.addTrustedSub", "Save someone to call."),
                };
              });
              return (
                <div
                  data-testid="section-scam-result"
                  className="mt-[14px] mb-[14px]"
                >
                  <ShowVyvaResultCard
                    contract={reviewContract}
                    testIdSuffix="scam-current"
                    reviewedLabel={isScamReview ? t("showVyva.contract.input.scam_review", "Scam, message, link, document, number, or company concern") : undefined}
                    thinkingLabel={result.explanation}
                    headerAction={(
                      <button
                        data-testid="button-tts-stop"
                        onClick={isTtsSpeaking ? stopTts : () => {
                          const riskLabel = t(riskLabelKey(result.riskLevel), result.riskLevel);
                          const firstStep = result.steps[0] ?? "";
                          const summary = firstStep
                            ? `${riskLabel}. ${result.resultTitle}. ${t("scamGuard.ttsStepIntro", "First step")}: ${firstStep}`
                            : `${riskLabel}. ${result.resultTitle}.`;
                          speakText(summary, language);
                        }}
                        aria-label={isTtsSpeaking ? t("scamGuard.ttsStop", "Stop reading") : t("scamGuard.ttsPlay", "Read aloud")}
                        className="flex items-center gap-[5px] rounded-full px-[10px] py-[5px] font-body text-[12px] font-semibold transition-all active:scale-95"
                        style={{
                          background: isTtsSpeaking ? rc.text : rc.bg,
                          color: isTtsSpeaking ? rc.bg : rc.text,
                          border: `1px solid ${rc.border}`,
                        }}
                      >
                        {isTtsSpeaking ? <VolumeX size={13} /> : <Volume2 size={13} />}
                        {isTtsSpeaking
                          ? t("scamGuard.ttsStop", "Stop")
                          : t("scamGuard.ttsPlay", "Read aloud")}
                      </button>
                    )}
                    actions={resultActions}
                    actionSubtitle={isScamReview ? t("showVyva.followUp.subtitle.scam", "Check before you reply, pay, call back, or share anything.") : undefined}
                    onActionSelect={(action) => handleScamReviewAction(action, reviewContract, reviewContext)}
                  />
                </div>
              );
            })()}

            <input
              ref={fileInputRef}
              type="file"
              accept={scamCaptureSource === "camera" ? "image/*" : "image/*,application/pdf,.pdf"}
              capture={scamCaptureSource === "camera" ? "environment" : undefined}
              className="hidden"
              onChange={handleFileSelect}
              data-testid="input-scam-check-file"
            />

            {scamLiveCameraOpen ? (
              <ShowVyvaLiveCamera
                useCaseId={scamReviewInput.useCaseId}
                onCapture={(file) => {
                  setScamLiveCameraOpen(false);
                  prepareScamCaptureFile(file);
                }}
                onUseDeviceCamera={() => openScamNativePicker("camera")}
                onUpload={() => openScamNativePicker("upload")}
                onCancel={() => setScamLiveCameraOpen(false)}
              />
            ) : null}

            {scamCaptureDraft ? (
              <ShowVyvaCaptureCoach
                evidence={scamCaptureDraft}
                useCaseId={scamReviewInput.useCaseId}
                busy={analyzing}
                onUse={submitScamEvidence}
                onRetake={retakeScamCapture}
                onClose={() => setScamCaptureDraft(null)}
              />
            ) : null}
          </div>
        </div>

        {/* Past Checks */}
        <div style={cardStyle}>
          <div
            className="px-[18px] py-[13px] flex items-center gap-3"
            style={{ background: "#F5EFE4", borderBottom: "1px solid #EDE5DB" }}
          >
            <div
              className="w-[36px] h-[36px] rounded-[12px] flex items-center justify-center flex-shrink-0"
              style={{ background: "#F5EFE4" }}
            >
              <History size={18} style={{ color: "#6B21A8" }} />
            </div>
            <p className="font-body text-[14px] font-semibold text-vyva-text-1">
              {t("scamGuard.history", "Past Checks")}
            </p>
          </div>

          <div className="p-[14px]">
            {historyLoading ? (
              <div className="flex justify-center py-6">
                <div
                  className="w-[28px] h-[28px] rounded-full border-2 animate-spin"
                  style={{ borderColor: "#6B21A8", borderTopColor: "transparent" }}
                />
              </div>
            ) : pastChecks.length === 0 ? (
              <p
                data-testid="text-scam-no-history"
                className="font-body text-[13px] text-center py-4"
                style={{ color: "#9CA3AF" }}
              >
                {t("scamGuard.noHistory", "No checks yet. Photo a suspicious document to get started.")}
              </p>
            ) : (
              <div className="space-y-[10px]">
                {pastChecks.map((check) => {
                  const colors = getRiskColors(check.risk_level);
                  const CheckIcon = colors.icon;
                  const isExpanded = expandedId === check.id;
                  const checkDate = new Date(check.checked_at).toLocaleDateString(undefined, {
                    day: "numeric", month: "short", year: "numeric",
                  });

                  return (
                    <div
                      key={check.id}
                      data-testid={`card-scam-check-${check.id}`}
                      className="rounded-[14px] border"
                      style={{ borderColor: "#EDE5DB", overflow: "hidden" }}
                    >
                      <button
                        className="w-full flex items-center gap-[12px] p-[12px] text-left transition-colors active:bg-gray-50"
                        onClick={() => setExpandedId(isExpanded ? null : check.id)}
                      >
                        {check.image_data ? (
                          <img
                            src={check.image_data}
                            alt={check.result_title}
                            className="w-[48px] h-[48px] rounded-[10px] object-cover flex-shrink-0 cursor-pointer"
                            onClick={(e) => { e.stopPropagation(); setFullScreenCheck(check); }}
                          />
                        ) : (
                          <div
                            className="w-[48px] h-[48px] rounded-[10px] flex items-center justify-center flex-shrink-0"
                            style={{ background: "#F5F3FF" }}
                          >
                            <FileText size={22} style={{ color: "#6B21A8" }} />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-[6px] mb-[2px]">
                            <span
                              data-testid={`text-scam-risk-${check.id}`}
                              className="font-body text-[11px] font-semibold px-[8px] py-[2px] rounded-full"
                              style={{ background: colors.bg, color: colors.text }}
                            >
                              {t(riskLabelKey(check.risk_level), check.risk_level)}
                            </span>
                          </div>
                          <p className="font-body text-[13px] font-semibold text-vyva-text-1 truncate">
                            {check.result_title}
                          </p>
                          <div className="flex items-center gap-[4px] mt-[2px]">
                            <Clock size={10} style={{ color: "#9CA3AF" }} />
                            <p className="font-body text-[11px]" style={{ color: "#9CA3AF" }}>{checkDate}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-[6px]">
                          <CheckIcon size={16} style={{ color: colors.text, flexShrink: 0 }} />
                          {isExpanded ? <ChevronUp size={14} style={{ color: "#9CA3AF" }} /> : <ChevronDown size={14} style={{ color: "#9CA3AF" }} />}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="px-[12px] pb-[12px]" style={{ borderTop: "1px solid #EDE5DB" }}>
                          <p className="font-body text-[11px] font-semibold uppercase tracking-wide mt-[10px] mb-[4px]" style={{ color: "#7C3AED" }}>
                            {t("scamGuard.explanation", "Assessment")}
                          </p>
                          <p className="font-body text-[12px] text-vyva-text-1 leading-snug mb-[10px]">
                            {check.explanation}
                          </p>
                          {check.steps.length > 0 && (
                            <>
                              <p className="font-body text-[11px] font-semibold uppercase tracking-wide mb-[6px]" style={{ color: "#7C3AED" }}>
                                {t("scamGuard.steps", "What to do")}
                              </p>
                              <ol className="space-y-[4px] mb-[10px]">
                                {check.steps.map((step, i) => (
                                  <li key={i} className="flex items-start gap-[8px]">
                                    <span
                                      className="font-body text-[10px] font-bold w-[16px] h-[16px] rounded-full flex items-center justify-center flex-shrink-0 mt-[1px]"
                                      style={{ background: colors.bg, color: colors.text }}
                                    >
                                      {i + 1}
                                    </span>
                                    <span className="font-body text-[12px] text-vyva-text-1">{step}</span>
                                  </li>
                                ))}
                              </ol>
                            </>
                          )}
                          <ScamGuardActionButtons
                            context={scamCheckToActionContext(check)}
                            trustedContactName={trustedContactName}
                            trustedContactPhone={profile?.caregiverContact}
                            trustedContactHref={trustedContactHref}
                            isCallActive={isCallActive}
                            onOpenConcierge={openScamConcierge}
                            onStartGuidance={handleCallCompanion}
                            onAddTrustedContact={openTrustedContactSetup}
                            compact
                            testIdSuffix={check.id}
                          />
                          <div className="flex gap-[8px] pt-[2px]">
                            {check.image_data && (
                              <button
                                data-testid={`button-view-scam-image-${check.id}`}
                                onClick={() => setFullScreenCheck(check)}
                                className="flex-1 py-[8px] rounded-[10px] font-body text-[12px] font-medium transition-colors active:opacity-80"
                                style={{ background: "#F5F3FF", color: "#6B21A8" }}
                              >
                                {t("scamGuard.viewImage", "View Image")}
                              </button>
                            )}
                            <button
                              data-testid={`button-delete-scam-check-${check.id}`}
                              onClick={() => deleteMutation.mutate(check.id)}
                              disabled={deleteMutation.isPending}
                              className="py-[8px] px-[14px] rounded-[10px] font-body text-[12px] font-medium transition-colors active:opacity-80 disabled:opacity-50"
                              style={{ background: "#FEE2E2", color: "#B91C1C" }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
};

export default ScamGuardScreen;
