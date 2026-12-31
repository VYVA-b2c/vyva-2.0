import { useLanguage } from "@/i18n";
import { BrainCoachFlowShell } from "@/components/brain/BrainCoachFlowShell";
import BrainCoachActivityGrid from "./BrainCoachActivityGrid";
import { getBrainCoachModule, type BrainCoachActivityDefinition } from "./brainCoachCatalog";

export default function ExecutiveFunctionPage({ extra }: { extra?: BrainCoachActivityDefinition[] } = {}) {
  const { t } = useLanguage();
  const module = getBrainCoachModule("thinking");
  const title = t(module.titleKey, module.title);

  return (
    <BrainCoachFlowShell
      lightOnly
      backLabel={t("common.back", "Back")}
      testId="executive-function-flow-shell"
      title={title}
      icon={module.icon}
      iconAccent={module.iconAccent}
      iconBg={module.tone.iconBg}
      iconColor={module.tone.iconColor}
      presentationId={module.presentationId}
      sceneId={module.sceneId}
    >
      <BrainCoachActivityGrid moduleId="thinking" lightOnly extra={extra} />
    </BrainCoachFlowShell>
  );
}
