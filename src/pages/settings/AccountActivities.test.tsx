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
const result = {nickname:"Alex", topics:["lecture"],completed:true,language:"fr",phone:"",revision:"opaque"};
function open() {
  render(<MemoryRouter><AccountActivities /></MemoryRouter>);
  const child = (screen.getByTitle("My activities") as HTMLIFrameElement).contentWindow!;
  const post = vi.spyOn(child,"postMessage").mockImplementation(()=>{});
  async function send(type:string, from=origin, source=child, fields:Record<string,unknown>={}) {
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message",{origin:from,source,data:{type:"activities:"+type,topics:["sport"],memory:true,...fields}}));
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
  expect(post).toHaveBeenCalledWith({type:"activities:load",nickname:"Alex",topics:["lecture"],completed:true,language:"fr",phone:"",medLog:true},origin);
  await send("loaded");
  await send("save");
  expect(api.mock.calls.map(([url])=>url)).toEqual(["/api/profile/companion","/api/profile/med","/api/profile/companion"]);
  expect(JSON.parse(api.mock.calls[2][1].body)).toEqual({revision:"opaque",topics:["sport"]});
});

it.each(["ES", "FR", "DE", "France", "", null])("only sends supported catalogue codes to the wizard (%s)", async medicineCountry => {
  api.mockResolvedValueOnce({ok:true, json:async()=>({...result, medicineCountry, country_code:"raw"})})
    .mockResolvedValueOnce({ok:true,json:async()=>({revision:"d".repeat(64),lastFour:"1234"})});
  const {send,post} = open();
  await send("ready");
  expect(post).toHaveBeenCalledWith({
    type:"activities:load", nickname:"Alex", topics:["lecture"], completed:true,
    language:"fr", phone:"", medLog:true, medLastFour:"1234",
    ...(medicineCountry === "ES" || medicineCountry === "FR" ? {medicineCountry} : {}),
  },origin);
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
    completed:true,language:"fr",phone:"",medLog:true,medLastFour:"1234"},origin);
  expect(api.mock.calls[1][1].headers).toEqual({"X-VYVA-Profile":"owner"});
});

it("advertises logging support without granting permission or returning records",async()=>{
  const {send,post}=open();
  const requestId="01234567-89ab-4cde-8f01-234567890abc";
  const entry={requestId,kind:"stock",name:"Test medicine",quantity:6,
    id:"untrusted",revision:"untrusted",confirmed:true};
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
  await send("log",origin,undefined,entry);
  expect(api).not.toHaveBeenCalled();
  await send("ready");
  await send("loaded");
  api.mockClear();
  post.mockClear();
  await send("log","https://example.org",undefined,entry);
  await send("log",origin,window,entry);
  expect(api).not.toHaveBeenCalled();

  const items=[{name:entry.name,unit:"units",id:"owned",revision:"current"}];
  api.mockResolvedValue({ok:true,json:async()=>({items})});
  await send("log",origin,undefined,entry);
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(api).toHaveBeenCalledTimes(1);
  expect(api.mock.calls[0][0]).toBe("/api/profile/med/log");
  expect(api.mock.calls[0][1].method).toBeUndefined();
  expect(post.mock.calls).toEqual([[{type:"activities:logResult",requestId,result:"cancel"},origin]]);

  confirm.mockReturnValue(true);
  api.mockResolvedValueOnce({ok:true,json:async()=>({items})}).mockResolvedValueOnce({status:201});
  await send("log",origin,undefined,entry);
  expect(api).toHaveBeenCalledTimes(3);
  const [url,options]=api.mock.calls[2];
  expect(url).toBe("/api/profile/med/log");
  expect(options.method).toBe("POST");
  expect(options.headers["X-VYVA-Profile"]).toBe("owner");
  expect(JSON.parse(options.body)).toEqual({id:"owned",revision:"current",kind:"stock",
    quantity:6,requestId,confirmed:true});
  expect(post.mock.calls.slice(1)).toEqual([[{type:"activities:logResult",requestId,result:"saved"},origin]]);
});
