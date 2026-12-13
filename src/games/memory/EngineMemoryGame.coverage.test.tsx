import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import EngineMemoryGame from "./EngineMemoryGame";
import type { EngineStep } from "../shared/engineSession";

afterEach(cleanup);
function show(activity_key:string,language:string,payload:Record<string,unknown>) {
  const engineStep={step_index:0,activity_key,area:"memory",level:5,params:{},completed:false,assets:[],
    content:{id:"qa",content_version:"test",language,payload:{source_variant_id:"qa",...payload}}} as EngineStep;
  render(<EngineMemoryGame engineStep={engineStep} userId="qa" onExit={vi.fn()} onEngineTrace={vi.fn()}/>);
}
it("explains German ordered recall and marks selection order",()=>{
  show("word_recall","de",{words:["Baum","Brot"],distractors:["Bild"],challenge_kind:"order"});
  expect(screen.getByText(/gezeigten Reihenfolge/)).toBeTruthy();
  fireEvent.click(screen.getByText("Ich bin bereit"));
  fireEvent.click(screen.getByText("Brot"));
  expect(screen.getByText("1")).toBeTruthy();
});
it("instructs reverse recall in Portuguese",()=>{
  show("sequence_memory","pt",{reverse:true});
  expect(screen.getByText(/ordem inversa/)).toBeTruthy();
});
it("renders a pattern instead of a blank emoji",()=>{
  show("memory_match","fr",{pair_items:[{id:"a",emoji:"",visual:{kind:"pattern",shape:"circle",motif:"solid",rotation:0,foreground:"#111",background:"#fff",secondary:"#eee"}}]});
  const card=screen.getByTestId("engine-memory-card-a-a");
  fireEvent.click(card);
  expect(card.querySelector("svg")).toBeTruthy();
  expect(screen.getByText("Quitter")).toBeTruthy();
});
