import { expect,it } from "vitest";
import { privateDual,matchesPrivateButtons } from "./privateDual.js";

it("binds the private link to the exact recipient, schedule and time",()=>{
  const token="t".repeat(48), schedule="a".repeat(64), phone="+12025550180", due=1800000000000;
  const dual=privateDual(token,schedule,phone,due);
  expect(dual.commitment).toBe("73827ef464a2542280e98ce01f5fa3a714f1f3508df7a706d6adc42f4d6cf68f");
  expect(dual.touch).toMatch(/^bc0200aa11ff[a-f0-9]{52}$/);
  expect(privateDual(token,schedule,phone+"1",due)).not.toEqual(dual);
  expect(privateDual(token,schedule,phone,due+1)).not.toEqual(dual);
  expect(privateDual(token,"b".repeat(64),phone,due)).not.toEqual(dual);
});

it("requires the approved game URL followed by a WhatsApp call",()=>{
  const game={type:"URL",url:"https://v2.vyva.life/brain-coach/scheduled#{{1}}"};
  const call={type:"VOICE_CALL"};
  const match=(...buttons:unknown[])=>matchesPrivateButtons([{type:"BUTTONS",buttons}]);
  expect(match(game,call)).toBe(true);
  expect(match(call,game)).toBe(false);
  expect(match({...game,url:"https://example.com"},call)).toBe(false);
  expect(match(game,{type:"PHONE_NUMBER"})).toBe(false);
});
