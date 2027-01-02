import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type {Request, Response} from "express";
import { companionPreferences } from "./companionPreferences.js";

const execute = vi.hoisted(() => vi.fn());
vi.mock("../db.js", () => ({db:{}}));
vi.mock("../lib/accountAudit.js", () => ({
  withAccountAudit: (_db: unknown, run: (tx: {execute: typeof execute}) => unknown) => run({execute}),
}));

async function request(actor?: string, profile?: string, body?: unknown) {
  const req = {user: actor && {id:actor}, get:()=>profile, method:body?"PATCH":"GET", body};
  const res = {set:vi.fn(), sendStatus:vi.fn(), json:vi.fn()};
  await companionPreferences(req as unknown as Request, res as unknown as Response);
  return res;
}
beforeEach(() => {
  execute.mockReset();
  vi.stubEnv("ACCOUNT_ACTIVITIES_ENABLED", "true");
});
afterEach(() => { vi.unstubAllEnvs(); });

it("requires a signed-in owner and explicit active profile", async () => {
  expect((await request()).sendStatus).toHaveBeenCalledWith(401);
  expect((await request("actor")).sendStatus).toHaveBeenCalledWith(400);
  expect(execute).not.toHaveBeenCalled();
  execute.mockResolvedValueOnce({rows:[]});
  expect((await request("actor","other")).sendStatus).toHaveBeenCalledWith(403);
  vi.stubEnv("ACCOUNT_ACTIVITIES_ENABLED", "false");
  expect((await request("actor","owner")).sendStatus).toHaveBeenCalledWith(404);
});

it("rejects consent, phone lookup, scheduling and stale writes", async () => {
  for (const extra of [{memory:true},{phone:"123"},{days:[1]},{consent:true}]) {
    const response = await request("actor","owner",{topics:["sport"],revision:"old",...extra});
    expect(response.sendStatus).toHaveBeenCalledWith(400);
  }
  expect(execute).not.toHaveBeenCalled();
  execute.mockResolvedValueOnce({rows:[{id:"owner",section:{hobbies:["Reading"]}}]});
  expect((await request("actor","owner",{topics:[],revision:"old"})).sendStatus).toHaveBeenCalledWith(409);
  expect(execute).toHaveBeenCalledTimes(1);
});

it.each([["fr","FR"],["  Francia  ","FR"],[" FR ","FR"],["Spain","ES"],["España","ES"],["FR","FR"],["Other",""],["DE",""],["",""],[null,""]])("uses only the active profile country %s for the medicine catalogue", async (country_code, expected) => {
  execute.mockResolvedValueOnce({rows:[{id:"owner", country_code, language:"en", phone:"+34600000000",section:null}]});
  const response = await request("actor","owner");
  const data = response.json.mock.calls[0][0];
  expect(data.medicineCountry).toBe(expected);
  expect(data).not.toHaveProperty("country_code");
});

it("rejects a stale save when the active profile country changes", async () => {
  const owner = {id:"owner",language:"fr",section:null};
  execute.mockResolvedValueOnce({rows:[{...owner,country_code:"ES"}]});
  const first = await request("actor","owner");
  const {revision} = first.json.mock.calls[0][0];
  expect(revision).toMatch(/^[a-f0-9]{64}$/);
  execute.mockResolvedValueOnce({rows:[{...owner,country_code:"FR"}]});
  const stale = await request("actor","owner",{topics:["sport"], revision});
  expect(stale.sendStatus).toHaveBeenCalledWith(409);
  expect(execute).toHaveBeenCalledTimes(2);
});
