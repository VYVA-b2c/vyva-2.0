import { act, render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import EngineMemoryGame from "./EngineMemoryGame";
import type { EngineStep } from "../shared/engineSession";

afterEach(()=>{cleanup();vi.useRealTimers();});
function show(activity_key:string,language:string,payload:Record<string,unknown>) {
  const engineStep={step_index:0,activity_key,area:"memory",level:5,params:{},completed:false,assets:[],
    content:{id:"qa",content_version:"test",language,payload:{source_variant_id:"qa",...payload}}} as EngineStep;
  const onEngineTrace=vi.fn();
  render(<EngineMemoryGame engineStep={engineStep} userId="qa" onExit={vi.fn()} onEngineTrace={onEngineTrace}/>);
  return onEngineTrace;
}
it("separates studying the words from choosing them", () => {
  show("word_recall", "en", { words: ["Pear", "Tree"], distractors: ["Plum"], challenge_kind: "first" });
  expect(screen.getByText("Remember these words and which came first.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "I’m ready" }));
  expect(screen.getByText("Tap all the words you saw. Start with the first.")).toBeVisible();
});

it("explains German ordered recall and marks selection order",()=>{
  show("word_recall","de",{words:["Baum","Brot"],distractors:["Bild"],challenge_kind:"order"});
  expect(screen.getByText(/gezeigten Reihenfolge/)).toBeTruthy();
  fireEvent.click(screen.getByText("Ich bin bereit"));
  fireEvent.click(screen.getByText("Brot"));
  expect(screen.getByText("1")).toBeTruthy();
});
it("instructs reverse recall in Portuguese",()=>{
  show("sequence_memory","pt",{reverse:true});
  expect(screen.getByText("Memorize a ordem e depois inverta-a.")).toBeTruthy();
});
it("shows one picture at a time and lets the player review or undo taps before submitting",async()=>{
  vi.useFakeTimers();
  const onTrace=show("sequence_memory","en",{tiles:[{id:"car",emoji:"🚗",label:"car"},{id:"boat",emoji:"⛵",label:"boat"}],sequence:["car","boat"],tempo_ms:600});
  expect(screen.getByText("Remember the order.")).toBeTruthy();
  expect(screen.queryAllByTestId(/^engine-sequence-tile-/)).toHaveLength(0);
  fireEvent.click(screen.getByTestId("button-engine-sequence-start"));
  expect(screen.getByTestId("engine-sequence-spotlight").textContent).toContain("car");
  await act(async()=>{await vi.advanceTimersByTimeAsync(600);});
  expect(screen.getByTestId("engine-sequence-spotlight").textContent).toContain("boat");
  await act(async()=>{await vi.advanceTimersByTimeAsync(600);});
  expect(screen.getByText("Your turn")).toBeTruthy();
  expect(screen.getByTestId("button-engine-sequence-submit")).toBeDisabled();
  fireEvent.click(screen.getByTestId("engine-sequence-tile-boat"));
  fireEvent.click(screen.getByTestId("button-engine-sequence-undo"));
  fireEvent.click(screen.getByTestId("engine-sequence-tile-car"));
  fireEvent.click(screen.getByTestId("engine-sequence-tile-boat"));
  expect(onTrace).not.toHaveBeenCalled();
  await act(async()=>{fireEvent.click(screen.getByTestId("button-engine-sequence-submit"));});
  expect(onTrace).toHaveBeenCalledWith({taps:["car","boat"]});
});
it("renders a pattern instead of a blank emoji",()=>{
  show("memory_match","fr",{pair_items:[{id:"a",emoji:"",visual:{kind:"pattern",shape:"circle",motif:"solid",rotation:0,foreground:"#111",background:"#fff",secondary:"#eee"}}]});
  const card=screen.getByTestId("engine-memory-card-a-a");
  fireEvent.click(card);
  expect(card.querySelector("svg")).toBeTruthy();
  expect(screen.getByText("Quitter")).toBeTruthy();
});
