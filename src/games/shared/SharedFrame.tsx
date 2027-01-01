import { stagedWellbeingRenderers } from "./WellbeingTouch";
import { Suspense, useEffect, useRef, useState } from "react";
import { WIRED as existing } from "./BrainCoachProgramRunner";
import type { EngineStep } from "./engineSession";
import "./sharedCoachFrame.css";

import {lazy} from "react";
const Connections=lazy(()=>import("../memory/EngineMemoryChoice"));
const Spatial=lazy(()=>import("../memory/EngineSpatial"));
const NumberGame=lazy(()=>import("../memory/EngineNumberMemory"));
const Story=lazy(()=>import("../memory/ScheduledStory"));
const WIRED:typeof existing={...existing,
 association_memory:p=><Connections {...p}/>,number_memory:p=><NumberGame {...p}/>,
 spatial_navigator:p=><Spatial {...p}/>,story_recall:p=><Story {...p}/>
};
const frameRenderers: typeof WIRED = { ...WIRED, ...stagedWellbeingRenderers };
// This frame only renders a single presented step. It cannot start a consumer session.
const parentOrigin = import.meta.env.VITE_BRAIN_COACH_CONSOLE_ORIGIN;
export default function SharedFrame() {
  const [step, setStep] = useState<EngineStep | null>(null);
  const started = useRef(false);
  const sent = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!parentOrigin || !parentOrigin.startsWith("https://") || window.parent === window) return;
    function receive(event: MessageEvent) {
      if (started.current || event.source !== window.parent || event.origin !== parentOrigin ||
          event.data?.type !== "coach.step" || !Object.hasOwn(frameRenderers,event.data.step?.activity_key)) return;
      started.current = true;
      setStep(event.data.step);
    }
    window.addEventListener("message",receive);
    window.parent.postMessage({type:"coach.ready"},parentOrigin);
    return () => window.removeEventListener("message",receive);
  },[]);
  useEffect(() => {
    const element = content.current;
    if (!step || !element || !parentOrigin || window.parent === window) return;
    let lastHeight = 0;
    function reportSize() {
      const height = Math.ceil(element.getBoundingClientRect().height);
      if (height <= 0 || height === lastHeight) return;
      lastHeight = height;
      window.parent.postMessage({type:"coach.size", height}, parentOrigin);
    }
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reportSize);
    observer.observe(element);
    reportSize();
    return () => observer.disconnect();
  }, [step]);
  if (!step) return null;
  const render = frameRenderers[step.activity_key];
  if (!render) return null;
  function submit(raw?:unknown) {
    if (sent.current) return;
    sent.current = true;
    window.parent.postMessage({type:"coach.trace", raw},parentOrigin);
  }
  return <div ref={content} className="shared-coach-frame">
    <Suspense fallback={<p role="status">…</p>}>{render({engineStep:step,userId:"shared-practice",
      onEngineTrace:submit,onExit:()=>submit()})}</Suspense>
  </div>;
}
