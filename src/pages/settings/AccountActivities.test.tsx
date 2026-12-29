import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AccountActivities from "./AccountActivities";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/lib/queryClient", () => ({apiFetch:api}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth:()=>({user:{id:"actor",activeProfileId:"owner",activeProfileRole:"elder"}}),
}));
vi.mock("@/lib/auth", () => ({getToken:()=>"test-token"}));
vi.mock("@/i18n", () => ({useLanguage:()=>({language:"en"})}));

const origin = "https://vyva-demo.mokadigital.chatgpt.site";
const result = {nickname:"Alex", topics:["lecture"],completed:true,language:"fr",medicineCountry:"ES",phone:"",revision:"opaque"};
function open() {
  render(<MemoryRouter><AccountActivities /></MemoryRouter>);
  const child = (screen.getByTitle("My activities") as HTMLIFrameElement).contentWindow!;
  const post = vi.spyOn(child,"postMessage").mockImplementation(()=>{});
  async function send(type:string, from=origin, source=child) {
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message",{origin:from,source,data:{type:"activities:"+type,topics:["sport"],memory:true}}));
    });
  }
  return {post,send};
}
beforeEach(()=>{
  vi.useFakeTimers();
  api.mockReset().mockResolvedValue({ok:true,json:async()=>result});
});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.useRealTimers();});

it("limits disclosure to the exact wizard and keeps consent out of explicit saves",async()=>{
  const {send,post}=open();
  await send("ready","https://example.org");
  await send("ready",origin,window);
  expect(api).not.toHaveBeenCalled();
  await send("ready");
  expect(post).toHaveBeenCalledWith({type:"activities:load",nickname:"Alex",topics:["lecture"],completed:true,language:"fr",medicineCountry:"ES",phone:""},origin);
  await send("loaded");
  await send("save");
  expect(api.mock.calls.map(([url])=>url)).toEqual(["/api/profile/companion","/api/profile/med","/api/profile/companion"]);
  expect(JSON.parse(api.mock.calls[2][1].body)).toEqual({revision:"opaque",topics:["sport"]});
});

it("clears an open frame after access is revoked without waiting for focus",async()=>{
  const {send}=open();
  await send("ready");
  await send("loaded");
  api.mockResolvedValueOnce({ok:false,status:403});
  await act(async()=>{await vi.advanceTimersByTimeAsync(30000);});
  expect(screen.queryByTitle("My activities")).toBeNull();
});

it("discloses only the paid destination suffix, never the subscription revision",async()=>{
  api.mockResolvedValueOnce({ok:true,json:async()=>result})
    .mockResolvedValueOnce({ok:true,json:async()=>({revision:"d".repeat(64),lastFour:"1234"})});
  const {send,post}=open();
  await send("ready");
  expect(post).toHaveBeenCalledWith({type:"activities:load",nickname:"Alex",topics:["lecture"],
    completed:true,language:"fr",medicineCountry:"ES",phone:"",medLastFour:"1234"},origin);
  expect(api.mock.calls[1][1].headers).toEqual({"X-VYVA-Profile":"owner"});
});
