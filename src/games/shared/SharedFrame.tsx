import { Suspense, useEffect, useRef, useState } from "react";
import { WIRED } from "./BrainCoachProgramRunner";
import type { EngineStep } from "./engineSession";

// This frame only renders a single presented step. It cannot start a consumer session.
const parentOrigin = import.meta.env.VITE_BRAIN_COACH_CONSOLE_ORIGIN;
export default function SharedFrame() {
  const [step, setStep] = useState<EngineStep | null>(null);
  const started = useRef(false);
  const sent = useRef(false);
  useEffect(() => {
    if (!parentOrigin || !parentOrigin.startsWith("https://") || window.parent === window) return;
    function receive(event: MessageEvent) {
      if (started.current || event.source !== window.parent || event.origin !== parentOrigin ||
          event.data?.type !== "coach.step" || !Object.hasOwn(WIRED,event.data.step?.activity_key)) return;
      started.current = true;
      setStep(event.data.step);
    }
    window.addEventListener("message",receive);
    window.parent.postMessage({type:"coach.ready"},parentOrigin);
    return () => window.removeEventListener("message",receive);
  },[]);
  if (!step) return null;
  const render = WIRED[step.activity_key];
  if (!render) return null;
  function submit(raw?:unknown) {
    if (sent.current) return;
    sent.current = true;
    window.parent.postMessage({type:"coach.trace", raw},parentOrigin);
  }
  return <Suspense fallback={<p>…</p>}>{render({engineStep:step,userId:"shared-practice",
    onEngineTrace:submit,onExit:()=>submit()})}</Suspense>;
}
