import { Check, Compass, Gift } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLanguage } from "@/i18n";
import {
  journeyLanguages, journeySettings, journeyTopics, type JourneyChoice, type JourneySettings,
} from "../../../shared/extraordinaryJourneys/settings";
import { journeyNote, journeyTab, journeyTabs } from "./journeyNotes";
import pictureCredits from "./pictureCredits.json";
import { wizardCopy } from "./wizardCopy";

export type WizardStep = "adventure" | "destination" | "review" | "avoid" | "style" | "dates" | "language";

const languageNames = { en: "English", fr: "Français", es: "Español", de: "Deutsch", pt: "Português" };
const covers = { past: "egypt", people: "marie_curie", world: "kyoto", wonders: "stonehenge" } as const;
const adventures = Object.keys(covers) as (keyof typeof covers)[];
const stops = ["adventure", "destination", "review"] as const;
const credits: Record<string, { author: string | null; licence: string; source: string }> = pictureCredits;
const picture = (key: string) => (Object.hasOwn(credits, key) ? `/assets/journeys/${key}.webp` : undefined);

function ChoiceMark({ className }: { className: string }) {
  return (
    <span aria-hidden="true" className={`absolute grid size-7 place-items-center rounded-full border-2 border-white bg-vyva-purple text-white ${className}`}>
      <Check size={15} strokeWidth={3.5} />
    </span>
  );
}

export default function JourneyWizard({ initial, started, choices, choiceName, isDark, copy, saving, notice, title, onSave, onCancel, onNotice }: {
  initial: JourneySettings;
  started: boolean;
  choices: JourneyChoice[];
  choiceName: (choice: JourneyChoice) => string;
  isDark: boolean;
  copy: WizardPageCopy;
  saving: boolean;
  notice: string;
  title: string;
  onSave: (settings: JourneySettings) => void;
  onCancel: () => void;
  onNotice: (message: string) => void;
}) {
  const { language } = useLanguage();
  const words = wizardCopy[language] ?? wizardCopy.en;
  const [draft, setDraft] = useState(initial);
  const [chosen, setChosen] = useState(started);
  const [step, setStep] = useState<WizardStep>("adventure");
  const [tab, setTab] = useState<number>(() => journeyTab(initial.first_journey ?? ""));
  const heading = useRef<HTMLHeadingElement>(null);
  const firstChoice = choices.find(({ key }) => key === draft.first_journey);
  const surprise = draft.adventure === "surprise";
  const destinations = choices.filter(({ adventure }) => adventure === draft.adventure);
  const tabNames = journeyTabs(draft.adventure, language);
  const stop = step === "adventure" ? 0 : step === "destination" ? 1 : 2;

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    const toTop = () => {
      document.documentElement.scrollTop = 0;
      const shell = document.querySelector("[data-testid='app-shell-scroll']");
      if (shell) shell.scrollTop = 0;
    };
    toTop();
    return toTop;
  }, [step]);

  const go = (next: WizardStep) => { onNotice(""); setStep(next); };
  const change = (values: Partial<JourneySettings>) => setDraft((current) => ({ ...current, ...values }));
  const chooseAdventure = (adventure: JourneySettings["adventure"]) => {
    setChosen(true);
    if (chosen && adventure === draft.adventure) return;
    setTab(0);
    change({ adventure, first_journey: adventure === "surprise" ? null : "surprise" });
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (step === "adventure") {
      if (chosen) go(surprise ? "review" : "destination");
    } else if (step !== "review") {
      if (journeySettings.safeParse(draft).success) go("review");
      else onNotice(copy.saveFailed);
    } else onSave(draft);
  }

  const card = isDark ? "bg-white/10 text-[#F7F0FF]" : "bg-white text-[#241C30] shadow-[0_2px_10px_rgba(53,19,66,0.08)]";
  const cardOn = isDark ? "bg-[#4A2A68] text-white ring-[3px] ring-[#C9A6EE]" : "bg-[#f2e8fc] text-[#241C30] ring-[3px] ring-vyva-purple";
  const quiet = isDark ? "text-[#D9CBE6]" : "text-[#5c4a69]";
  const link = isDark ? "text-[#DCC2F7]" : "text-vyva-purple";
  const focus = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-vyva-purple";

  const pictureCard = (key: string, label: string, note: string, src: string | undefined, selected: boolean, select: () => void) => (
    <button key={key} type="button" aria-pressed={selected} onClick={select}
      className={`relative flex min-h-[80px] w-full items-stretch overflow-hidden rounded-[20px] text-left ${focus} ${selected ? cardOn : card}`}>
      <span aria-hidden="true" className={`relative grid w-24 shrink-0 place-items-center overflow-hidden ${isDark ? "bg-white/10" : "bg-[#f2e8fc]"}`}>
        {src ? <img src={src} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover object-[50%_28%]" /> : <Compass />}
      </span>
      <span className="min-w-0 self-center px-3.5 py-2">
        <span className="block text-balance font-display text-[20px] font-semibold leading-tight tracking-[-0.02em]">{label}</span>
        {note && <span className={`mt-0.5 block text-[16px] leading-snug ${quiet}`}>{note}</span>}
      </span>
      {selected && <ChoiceMark className="left-1.5 top-1.5" />}
    </button>
  );
  const surpriseCard = (selected: boolean, select: () => void) => (
    <button type="button" aria-pressed={selected} onClick={select}
      className={`relative flex min-h-[80px] w-full items-center overflow-hidden rounded-[20px] bg-[#4c158d] text-left text-white ${focus} ${selected ? `ring-[3px] ${isDark ? "ring-[#C9A6EE]" : "ring-vyva-purple"} ring-offset-2 ${isDark ? "ring-offset-[#160D1C]" : "ring-offset-white"}` : ""}`}>
      <span aria-hidden="true" className="grid w-24 shrink-0 place-items-center">
        <span className="grid size-[52px] place-items-center rounded-full bg-[#f1c74e] text-[#4c158d]"><Gift size={27} strokeWidth={1.8} /></span>
      </span>
      <span className="my-2 min-w-0 border-l-2 border-dashed border-[#a780d1] px-3.5">
        <span className="block font-display text-[20px] font-semibold leading-tight tracking-[-0.02em]">{copy.surprise}</span>
        <span className="mt-0.5 block text-[16px] leading-snug text-[#efe2fb]">{words.surpriseNote}</span>
      </span>
      {selected && <ChoiceMark className="left-1.5 top-1.5" />}
    </button>
  );
  const option = (key: string, label: string, selected: boolean, select: () => void) => (
    <button key={key} type="button" aria-pressed={selected} onClick={select}
      className={`flex min-h-[58px] items-center justify-center gap-2 rounded-[18px] border-2 px-3 py-2 text-[17px] font-semibold leading-tight ${focus} ${selected
        ? "border-vyva-purple bg-vyva-purple text-white" : isDark ? "border-white/30 bg-white/5" : "border-[#d9cde6] bg-white"}`}>
      {selected && <Check aria-hidden="true" size={18} strokeWidth={3} className="shrink-0" />}{label}
    </button>
  );
  const dateText = (value: string) => new Intl.DateTimeFormat(language === "en" ? "en-GB" : language, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(value));
  const { start_date: from, end_date: until } = draft.schedule;
  const dates = [from && `${words.from} ${dateText(from)}`, until && `${words.until} ${dateText(until)}`].filter(Boolean).join(", ") || words.anyDay;
  const rows: [WizardStep, string, string][] = [
    ["adventure", words.adventure, surprise ? copy.surprise : copy.kinds[draft.adventure as keyof typeof covers]],
    ...(surprise ? [] : [["destination", words.first, firstChoice ? choiceName(firstChoice) : copy.surprise] as [WizardStep, string, string]]),
    ["avoid", copy.avoid, draft.avoid_topics.map((topic) => copy.topics[topic]).join(", ") || words.none],
    ["style", copy.style, `${draft.detail_level === "light" ? copy.light : copy.rich}${draft.playful_questions ? `, ${words.withQuestions}` : ""}`],
    ["dates", words.dates, dates],
    ["language", copy.language, languageNames[draft.language]],
  ];
  const question = {
    adventure: copy.adventure, destination: draft.adventure === "people" ? copy.firstPerson : copy.first, review: copy.summary,
    avoid: copy.avoid, style: copy.style, dates: words.dates, language: copy.language,
  }[step];
  const shown = step === "adventure" ? adventures.map((key) => covers[key]) : step === "destination" ? destinations.map(({ key }) => key) : step === "review" && firstChoice ? [firstChoice.key] : [];
  const shownCredits = shown.filter((key) => picture(key));
  const field = `mt-1.5 min-h-[58px] w-full rounded-[18px] border-2 px-4 text-[18px] ${isDark ? "border-white/40 bg-white/5 [color-scheme:dark]" : "border-[#8c7a9b] bg-white"}`;

  return (
    <form onSubmit={submit} noValidate className="mx-auto w-full max-w-[520px] pb-24">
      <p className={`text-[16px] font-semibold ${link}`}>{title}</p>
      <div role="progressbar" aria-label={words.progress} aria-valuemin={1} aria-valuemax={3} aria-valuenow={stop + 1} className="mt-2 flex h-8 items-center">
        {stops.map((name, index) => (
          <span key={name} className={`flex items-center ${index ? "flex-1" : ""}`}>
            {index > 0 && <span className={`h-0 flex-1 border-t-[3px] ${index <= stop ? "border-solid border-[#8a4fcb]" : "border-dashed border-[#b9a3d0]"}`} />}
            {index === stop
              ? <span className="grid size-8 place-items-center rounded-full bg-[#f1c74e] text-[#4c158d]"><Compass aria-hidden="true" size={21} /></span>
              : <span className={`size-3.5 rounded-full border-[3px] ${index < stop ? "border-[#8a4fcb] bg-[#8a4fcb]" : "border-[#b9a3d0]"}`} />}
          </span>
        ))}
      </div>
      <h2 ref={heading} tabIndex={-1} className="mb-3 mt-3 text-balance font-display text-[25px] font-semibold leading-tight tracking-[-0.03em] outline-none">{question}</h2>

      {step === "adventure" && (
        <div role="group" aria-label={question} className="grid gap-2.5">
          {adventures.filter((key) => choices.some(({ adventure }) => adventure === key)).map((key) =>
            pictureCard(key, copy.kinds[key], words.kindNotes[key], picture(covers[key]), chosen && draft.adventure === key, () => chooseAdventure(key)))}
          {surpriseCard(chosen && surprise, () => chooseAdventure("surprise"))}
        </div>
      )}

      {step === "destination" && <>
        <div role="group" aria-label={words.themes} className={`mb-3 grid grid-cols-3 gap-1 rounded-[20px] p-1 ${isDark ? "bg-white/10" : "bg-[#efe6f8]"}`}>
          {tabNames.map((name, index) => (
            <button key={name} type="button" aria-pressed={tab === index} onClick={() => setTab(index)}
              className={`min-h-[48px] rounded-[16px] px-1 text-[15px] font-semibold leading-tight [overflow-wrap:anywhere] ${focus} ${tab === index ? "bg-vyva-purple text-white" : link}`}>{name}</button>
          ))}
        </div>
        <div role="group" aria-label={question} className="grid gap-2.5">
          {destinations.filter(({ key }) => journeyTab(key) === tab).map((choice) =>
            pictureCard(choice.key, choiceName(choice), journeyNote(choice.key, language), picture(choice.key), draft.first_journey === choice.key, () => change({ first_journey: choice.key })))}
          {surpriseCard(draft.first_journey === "surprise", () => change({ first_journey: "surprise" }))}
        </div>
      </>}

      {step === "review" && <>
        <section className={`overflow-hidden rounded-[24px] ${isDark ? "bg-white/10" : "bg-[#fff0d6]"}`}>
          {firstChoice && picture(firstChoice.key)
            ? <img src={picture(firstChoice.key)} alt="" className="h-40 w-full object-cover object-[50%_35%]" />
            : <span aria-hidden="true" className="grid h-28 place-items-center bg-[#4c158d]"><span className="grid size-16 place-items-center rounded-full bg-[#f1c74e] text-[#4c158d]"><Gift size={34} /></span></span>}
          <div className={`border-t-[3px] border-dashed px-5 py-4 ${isDark ? "border-white/30" : "border-[#e3c48c]"}`}>
            <p className={`font-display text-[22px] font-semibold leading-tight ${isDark ? "text-white" : "text-[#4c158d]"}`}>{firstChoice ? choiceName(firstChoice) : copy.surprise}</p>
            <p className="mt-1 text-[16px] leading-snug">{firstChoice ? journeyNote(firstChoice.key, language) : words.surpriseNote}</p>
            <p className="mt-2 text-[16px] leading-snug">{words.stopAnytime}</p>
          </div>
        </section>
        <dl className={`mt-4 rounded-[22px] px-4 py-1 ${card}`}>
          {rows.map(([target, label, value], index) => (
            <div key={target} className={`flex items-center justify-between gap-3 py-2 ${index ? `border-t ${isDark ? "border-white/15" : "border-[#e6deef]"}` : ""}`}>
              <div className="min-w-0">
                <dt className={`text-[15px] ${quiet}`}>{label}</dt>
                <dd className="text-[17px] font-semibold leading-snug">{value}</dd>
              </div>
              <button type="button" disabled={saving} aria-label={`${words.edit}: ${label}`} onClick={() => go(target)}
                className={`min-h-[48px] shrink-0 px-1 text-[16px] font-semibold underline underline-offset-4 ${focus} ${link}`}>{words.edit}</button>
            </div>
          ))}
        </dl>
      </>}

      {step === "avoid" && <>
        <div role="group" aria-label={question} className="grid grid-cols-2 gap-2.5">
          {journeyTopics.map((topic) => option(topic, copy.topics[topic], draft.avoid_topics.includes(topic), () => change({
            avoid_topics: draft.avoid_topics.includes(topic) ? draft.avoid_topics.filter((entry) => entry !== topic) : [...draft.avoid_topics, topic],
          })))}
        </div>
        <p className={`mt-4 text-[16px] ${quiet}`}>{words.optional}</p>
      </>}

      {step === "style" && <>
        <div role="group" aria-label={question} className="grid grid-cols-2 gap-2.5">
          {option("light", copy.light, draft.detail_level === "light", () => change({ detail_level: "light" }))}
          {option("rich", copy.rich, draft.detail_level === "rich", () => change({ detail_level: "rich" }))}
        </div>
        <h3 className="mb-3 mt-7 text-[19px] font-semibold">{copy.questions}</h3>
        <div role="group" aria-label={copy.questions} className="grid grid-cols-2 gap-2.5">
          {option("yes", words.yes, draft.playful_questions, () => change({ playful_questions: true }))}
          {option("no", words.no, !draft.playful_questions, () => change({ playful_questions: false }))}
        </div>
      </>}

      {step === "dates" && (
        <div className="grid gap-5">
          <label className="text-[17px] font-semibold">{copy.from}<input className={field} type="date" value={from ?? ""}
            onChange={(event) => change({ schedule: { ...draft.schedule, start_date: event.target.value || null } })} /></label>
          <label className="text-[17px] font-semibold">{copy.until}<input className={field} type="date" value={until ?? ""} min={from ?? undefined}
            onChange={(event) => change({ schedule: { ...draft.schedule, end_date: event.target.value || null } })} /></label>
        </div>
      )}

      {step === "language" && (
        <div role="group" aria-label={question} className="grid grid-cols-2 gap-2.5">
          {journeyLanguages.map((code) => option(code, languageNames[code], draft.language === code, () => change({ language: code })))}
        </div>
      )}

      {notice && <p role="alert" className="mt-4 rounded-2xl bg-red-50 px-4 py-3 text-[17px] text-red-900">{notice}</p>}

      {shownCredits.length > 0 && (
        <details className={`mt-5 text-[14px] ${quiet}`}>
          <summary className="inline-flex min-h-11 cursor-pointer items-center underline underline-offset-4">{words.credits}</summary>
          <p>{words.cropped}</p>
          <ul className="mt-1 grid gap-1.5">
            {shownCredits.map((key) => {
              const choice = choices.find((entry) => entry.key === key);
              return <li key={key}><a href={credits[key].source} target="_blank" rel="noreferrer" className="underline">
                {[choice ? choiceName(choice) : null, credits[key].author, credits[key].licence, "Wikimedia Commons"].filter(Boolean).join(", ")}
              </a></li>;
            })}
          </ul>
        </details>
      )}

      <div className={`fixed left-1/2 w-full max-w-[520px] -translate-x-1/2 bottom-[calc(88px+env(safe-area-inset-bottom))] z-20 border-t ${isDark ? "border-white/15 bg-[#160D1C]" : "border-[#eadff4] bg-white"}`}>
        <div className="mx-auto flex max-w-[520px] items-center gap-3 px-4 py-2.5">
          <button type="button" disabled={saving} className={`min-h-[56px] shrink-0 px-2 text-[17px] font-semibold ${focus} ${link}`}
            onClick={() => {
              if (step === "adventure") onCancel();
              else go(step === "destination" ? "adventure" : step === "review" ? (surprise ? "adventure" : "destination") : "review");
            }}>{step === "adventure" ? copy.cancel : copy.back}</button>
          <button type="submit" disabled={saving || (step === "adventure" && !chosen)}
            className={`min-h-[56px] flex-1 rounded-[18px] bg-vyva-purple px-3 text-[18px] font-semibold text-white disabled:opacity-60 ${focus}`}>
            {step === "review" ? (saving ? copy.saving : copy.save) : copy.next}
          </button>
        </div>
      </div>
    </form>
  );
}

type Topic = typeof journeyTopics[number];
type WizardPageCopy = {
  adventure: string; first: string; firstPerson: string; surprise: string; kinds: Record<keyof typeof covers, string>;
  style: string; light: string; rich: string; questions: string; avoid: string; topics: Record<Topic, string>;
  from: string; until: string; language: string; next: string; back: string; cancel: string; summary: string;
  save: string; saving: string; saveFailed: string;
};
