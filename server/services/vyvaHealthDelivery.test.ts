/* eslint-disable @typescript-eslint/no-explicit-any -- In-memory receipt transaction adapter. */
import { beforeEach,describe,expect,it,vi } from "vitest";
const state=vi.hoisted(()=>({row:null as any,writes:0}));
vi.mock("../db.js",()=>{
  const db:any={execute:async()=>{},select:()=>({from:()=>({where:()=>({limit:()=>({for:async()=>state.row?[state.row]:[]})})})}),update:()=>({set:(value:any)=>({where:async()=>{state.writes++;Object.assign(state.row,value);}})})};
  db.transaction=async(fn:any)=>fn(db);return {db};
});
import { saveHealthDelivery } from "./vyvaHealthDelivery.js";
import type { HealthDelivery } from "../lib/vyvaHealthInbound.js";
const receipt:HealthDelivery={id:"wamid.test",recipient:"+34664338991",status:"failed",at:"2026-12-06T18:20:00.000Z",errors:[{code:131049,title:"Not delivered",details:"Provider explanation"}]};
beforeEach(()=>{state.row={id:"log-id",status:"accepted",metadata:{senderPhoneNumberId:"1415540394986232",automationEnabled:false}};state.writes=0;});
describe("delivery receipt storage",()=>{
  it("preserves provider failure details and never marks it delivered",async()=>{
    expect(await saveHealthDelivery(receipt)).toBe(true);
    expect(state.row).toMatchObject({status:"failed",metadata:{deliveryErrors:receipt.errors,deliveryStatusAt:receipt.at,automationEnabled:false}});
  });
  it("ignores unknown sends and duplicate receipts",async()=>{
    state.row=null;expect(await saveHealthDelivery(receipt)).toBe(false);expect(state.writes).toBe(0);
    state.row={status:"failed",metadata:{deliveryStatusAt:receipt.at}};
    expect(await saveHealthDelivery(receipt)).toBe(false);expect(state.writes).toBe(0);
  });
  it("does not regress a read receipt when sent, delivered or failed arrives later",async()=>{
    state.row.status="read";
    for (const status of ["sent","delivered","failed"] as const) expect(await saveHealthDelivery({...receipt,status})).toBe(false);
    expect(state.writes).toBe(0);
  });
});
