import { lazy, Suspense } from "react";
import { useLanguage } from "@/i18n";
import { useEngineProgram } from "./useEngineProgram";
import type { EngineStep } from "./engineSession";

const NumberTrails = lazy(() => import("../NumberTrails"));
const FaceNameMatch = lazy(() => import("../FaceNameMatch"));
const EngineMemoryGame = lazy(() => import("../memory/EngineMemoryGame"));
const CategorySort = lazy(() => import("../CategorySort"));

/**
 * Runs a Brain Coach program through the engine.
 *
 * The engine decides the activity, the level and the content item for each
 * slot; this page only mounts whichever component can render the activity it
 * is handed and passes the trace back. Components take an `engineStep` and
 * report what the member did — they neither start nor finish the session.
 *
 * Activities appear here only after they can render a server-served item and
 * return a raw trace. Registration is not release: each activity still needs
 * reviewed active content and an active programme slot before members can run
 * it. The Touch memory batch is initially released only through its explicit
 * pilot programme, never through an area slot.
 */

type ActivityProps = {
  userId: string;
  engineStep: EngineStep;
  onEngineTrace: (rawResponse: unknown) => void | Promise<void>;
  onExit: () => void;
};

/**
 * Exported so `engineContract.test.tsx` can iterate the real registry rather
 * than a copy of it. A copy would drift, and the point of that test is that
 * wiring a new activity here fails until its engine contract is covered.
 */
export const WIRED: Record<string, (props: ActivityProps) => JSX.Element> = {
  number_trails: (props) => <NumberTrails {...props} />,
  face_name_match: (props) => <FaceNameMatch {...props} />,
  memory_match: (props) => <EngineMemoryGame {...props} />,
  word_recall: (props) => <EngineMemoryGame {...props} />,
  sequence_memory: (props) => <EngineMemoryGame {...props} />,
  category_sort: (props) => <CategorySort {...props} />,
  // remember_later is deliberately NOT registered yet, though the component
  // now takes these props and its trace is correct. Its content does not fit
  // what the activity currently tells the member: of 400 items in
  // Development, 240 carry a second intention the intro never renders and 80
  // more carry a time target it never states, so 320 of 640 served intentions
  // are timed and none of their targets reach the screen. The scorer counts
  // every served intention, so a member who performs the one they were told
  // about scores 50% on a dual round, and sustained 50% is what moves a level
  // down. The copy is part of the instrument: how a time target should be
  // shown to a member is a product decision, not a wiring detail, so the
  // activity stays on its own page until that is settled.
};

export default function BrainCoachProgramRunner({
  programKey,
  userId,
  onExit,
}: {
  programKey: string;
  userId: string;
  onExit: () => void;
}) {
  const { t } = useLanguage();
  const program = useEngineProgram(programKey, Boolean(userId));

  // Every way out of here goes through the hook: an open session that nobody
  // closes is a row that stays open for good, since `startSession` mints a new
  // row for a new key rather than adopting an orphan. Today both programs open
  // on a slot this phase does not wire, so this is the ordinary path and not
  // the edge case.
  const exit = () => { void program.leave().then(onExit, onExit); };

  const frame = (body: React.ReactNode, testId: string) => (
    <div className="min-h-screen bg-[#F8F4EF] flex items-center justify-center p-6" data-testid={testId}>
      <div className="max-w-md text-center space-y-4">{body}</div>
    </div>
  );

  if (program.status === "starting") {
    return frame(
      <p className="text-lg text-[#4A4A4A]">
        {t("brainCoach.runner.preparing", "Getting your session ready…")}
      </p>,
      "runner-preparing",
    );
  }

  if (program.status === "error") {
    return frame(
      <>
        <p className="text-lg text-[#4A4A4A]">
          {t("brainCoach.runner.unavailable", "We could not start your session just now. Please try again in a moment.")}
        </p>
        <button type="button" onClick={exit} className="underline text-[#4A4A4A]" data-testid="button-runner-exit">
          {t("brainCoach.runner.back", "Go back")}
        </button>
      </>,
      "runner-error",
    );
  }

  if (program.status === "completed" || !program.step) {
    return frame(
      <>
        <p className="text-xl text-[#2F2F2F]">
          {t("brainCoach.runner.done", "That is your session done. Nicely kept up.")}
        </p>
        <button type="button" onClick={exit} className="underline text-[#4A4A4A]" data-testid="button-runner-exit">
          {t("brainCoach.runner.back", "Go back")}
        </button>
      </>,
      "runner-complete",
    );
  }

  const render = WIRED[program.step.activity_key];
  if (!render) {
    return frame(
      <>
        <p className="text-lg text-[#4A4A4A]" data-testid="runner-unwired-activity">
          {t("brainCoach.runner.notReady", "This part of the session is not ready yet. You can still play it on its own page.")}
        </p>
        <button type="button" onClick={exit} className="underline text-[#4A4A4A]" data-testid="button-runner-exit">
          {t("brainCoach.runner.back", "Go back")}
        </button>
      </>,
      "runner-unwired",
    );
  }

  return (
    <Suspense fallback={frame(<p className="text-lg text-[#4A4A4A]">{t("brainCoach.runner.preparing", "Getting your session ready…")}</p>, "runner-preparing")}>
      {render({
        userId,
        engineStep: program.step,
        onEngineTrace: program.submit,
        onExit: exit,
      })}
    </Suspense>
  );
}
