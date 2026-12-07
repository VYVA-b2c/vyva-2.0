import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../db.js",()=>({pool:{query:vi.fn(async()=>({rows:[]}))}}));

import { pool } from "../db.js";
import { b2cPreferencesToAssignmentIntent } from "../lib/brainCoachAssignmentAdapter.js";
import brainCoachRouter, { isBrainCoachVoicePilotMember, resolveBrainCoachVoiceLaunch } from "./brainCoach";

afterEach(()=>{
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.mocked(pool.query).mockReset();
  vi.mocked(pool.query).mockResolvedValue({rows:[]} as never);
});

describe("Brain Coach VYVA voice launch",()=>{
  it("is restricted to the explicit pilot member",()=>{
    const env={
      VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS:"synthetic-member",
      BRAIN_COACH_VOICE_PROGRAM_KEY:"voice-pilot",
      BRAIN_COACH_VOICE_PROVIDER:"openai",
    } as NodeJS.ProcessEnv;
    expect(resolveBrainCoachVoiceLaunch("synthetic-member",env)).toEqual({provider:"openai",programKey:"voice-pilot"});
    expect(isBrainCoachVoicePilotMember("synthetic-member",env)).toBe(true);
    expect(isBrainCoachVoicePilotMember("real-member",env)).toBe(false);
    expect(()=>resolveBrainCoachVoiceLaunch("real-member",env)).toThrow("not enabled");
  });

  it("fails closed without a program and defaults transport to stub",()=>{
    expect(()=>resolveBrainCoachVoiceLaunch("synthetic-member",{
      VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS:"synthetic-member",
    } as NodeJS.ProcessEnv)).toThrow("program is not configured");
    expect(resolveBrainCoachVoiceLaunch("synthetic-member",{
      VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS:"synthetic-member",
      BRAIN_COACH_VOICE_PROGRAM_KEY:"voice-pilot",
    } as NodeJS.ProcessEnv)).toEqual({provider:"stub",programKey:"voice-pilot"});
  });

  it("creates a short-lived transport token with fixed server instructions",async()=>{
    vi.stubEnv("VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS","synthetic-member");
    vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEY","voice-pilot");
    vi.stubEnv("BRAIN_COACH_VOICE_PROVIDER","openai");
    vi.stubEnv("OPENAI_API_KEY","server-only-key");
    const fetchMock=vi.fn(async()=>new Response(JSON.stringify({value:"ephemeral",expires_at:123}),{status:200,headers:{"content-type":"application/json"}}));
    vi.stubGlobal("fetch",fetchMock);
    const app=express();
    app.use(express.json());
    app.use((req,_res,next)=>{(req as typeof req & {user:{id:string}}).user={id:"synthetic-member"};next();});
    app.use("/api/brain-coach",brainCoachRouter);
    const response=await request(app).post("/api/brain-coach/voice-token").send({});
    expect(response.status).toBe(200);
    expect(response.body).toEqual({provider:"openai",program_key:"voice-pilot",value:"ephemeral",expires_at:123});
    const [url,options]=fetchMock.mock.calls[0] as unknown as [string,{headers:Record<string,string>;body:string}];
    expect(url).toBe("https://api.openai.com/v1/realtime/client_secrets");
    expect(options.headers.authorization).toBe("Bearer server-only-key");
    expect(options.headers["OpenAI-Safety-Identifier"]).not.toContain("synthetic-member");
    expect(JSON.parse(options.body as string).session.instructions).toContain("choose questions");
  });

  it("uses the member's active immutable Voice assignment program",async()=>{
    vi.stubEnv("VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS","synthetic-member");
    vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEY","voice-pilot");
    vi.stubEnv("BRAIN_COACH_VOICE_PROVIDER","stub");
    const intent=b2cPreferencesToAssignmentIntent({preferences:{},modePolicy:"voice"});
    vi.mocked(pool.query).mockResolvedValueOnce({rows:[{
      program_key:"bca_2_00000000000040008000000000000123_v",
      state:"active",
      started_at:"2026-12-07T10:00:00.000Z",
      ended_at:null,
      slots:[{kind:"activity",activityKey:"reverse_digits",assignment:{
        id:"00000000-0000-4000-8000-000000000123",
        version:2,
        createdAt:"2026-12-07T10:00:00.000Z",
        mode:"voice",
        previewStatus:"green",
        intent,
      }}],
    }]} as never);
    const app=express();
    app.use(express.json());
    app.use((req,_res,next)=>{(req as typeof req & {user:{id:string}}).user={id:"synthetic-member"};next();});
    app.use("/api/brain-coach",brainCoachRouter);

    const response=await request(app).post("/api/brain-coach/voice-token").send({});

    expect(response.status).toBe(200);
    expect(response.body.program_key).toBe("bca_2_00000000000040008000000000000123_v");
  });
});
