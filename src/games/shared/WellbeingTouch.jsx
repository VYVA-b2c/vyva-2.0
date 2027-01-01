import { useRef } from "react";
import { useLanguage } from "@/i18n";
import CuriousMinds from "../ManualCuriousMinds";
import ScentMemory from "../ManualScentMemory";
import BreathGarden, { BREATH_GARDEN_PATTERN } from "../ManualBreathGarden";
import { reviewed, useWellbeingCopy } from "../Wellbeing";

// The server must issue one immutable, reviewed pin per step.
// Never pass a consumer identity or use the signed-in loaders in the OS frame.
export default function WellbeingTouch({ pin, onEngineTrace, onExit }) {
  const { language, t } = useLanguage();
  const copy = useWellbeingCopy();
  const sent = useRef(false);
  const once = (completed) => {
    if (sent.current) return;
    sent.current = true;
    if (completed) onEngineTrace({ participated: true });
    else onExit();
  };
  const props = { userId: "", participation: () => once(true), onExit: () => once(false) };
  if (pin?.mode === "touch" && pin.contractVersion === 1 && pin.language === language &&
      ["en","es","pt","fr","de"].includes(language) && typeof pin.version === "string" && pin.version.trim()) {
    if (pin.key === "breath_garden" && pin.pattern === BREATH_GARDEN_PATTERN.id)
      return <BreathGarden {...props} />;
    if (pin.key === "scent_memory" && pin.prompt?.rejected === false &&
        reviewed(pin.prompt, language, ["scent_name", "scent_description", "guiding_question"]))
      return <ScentMemory {...props} pinnedPrompt={pin.prompt} />;
    if (pin.key === "curious_minds_touch" && reviewed(pin.hook, language, ["fact_prompt", "fact_answer"]) &&
        reviewed(pin.prompt, language, ["prompt_text"]))
      return <CuriousMinds {...props} previewData={pin} />;
  }
  return <section><p role="alert">{copy.unavailable}</p>
    <button type="button" className="min-h-12" onClick={props.onExit}>{t("common.exit", "Exit")}</button>
  </section>;
}

// SharedFrame registry only. Never reuse the
// consumer program registry until it supports participation-only completions.
function renderWellbeing({ engineStep, onEngineTrace, onExit }) {
  const content = engineStep?.content;
  const payload = content?.payload;
  const pin = payload && {
    ...payload,
    version: content.content_version,
    key: engineStep.activity_key,
  };
  return <WellbeingTouch pin={pin} onEngineTrace={onEngineTrace} onExit={onExit} />;
}

export const stagedWellbeingRenderers = Object.freeze({
  breath_garden: renderWellbeing,
  scent_memory: renderWellbeing,
  curious_minds_touch: renderWellbeing,
});
