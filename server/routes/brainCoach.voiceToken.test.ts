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
      BRAIN_COACH_VOICE_PROVIDER:"studio",
    } as NodeJS.ProcessEnv;
    expect(resolveBrainCoachVoiceLaunch("synthetic-member",env)).toEqual({provider:"studio",programKey:"voice-pilot"});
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

  it("returns the Studio launch and proxies the WebRTC offer without exposing the product credential",async()=>{
    vi.stubEnv("VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS","synthetic-member");
    vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEY","voice-pilot");
    vi.stubEnv("BRAIN_COACH_VOICE_PROVIDER","studio");
    vi.stubEnv("VYVA_STUDIO_PRODUCT_COACH_URL","https://studio.example/api/vyva-product-coach");
    vi.stubEnv("VYVA_STUDIO_B2C_TOKEN","s".repeat(40));
    const fetchMock=vi.fn(async()=>new Response(JSON.stringify({sdp:"v=0\r\nstudio-answer",agent:"vyva-brain-coach",version:2,model:"gpt-realtime-2.1",voice:"marin"}),{status:200,headers:{"content-type":"application/json"}}));
    vi.stubGlobal("fetch",fetchMock);
    const app=express();
    app.use(express.json());
    app.use((req,_res,next)=>{(req as typeof req & {user:{id:string}}).user={id:"synthetic-member"};next();});
    app.use("/api/brain-coach",brainCoachRouter);
    const launch=await request(app).post("/api/brain-coach/voice-token").send({});
    expect(launch.status).toBe(200);
    expect(launch.body).toEqual({provider:"studio",program_key:"voice-pilot"});
    expect(fetchMock).not.toHaveBeenCalled();

    const response=await request(app).post("/api/brain-coach/voice-offer").send({sdp:"v=0\r\nclient-offer"});
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({sdp:"v=0\r\nstudio-answer",agent:"vyva-brain-coach",version:2});
    const [url,options]=fetchMock.mock.calls[0] as unknown as [URL,{headers:Record<string,string>;body:string}];
    expect(String(url)).toBe("https://studio.example/api/vyva-product-coach");
    expect(options.headers.authorization).toBe("Bearer "+"s".repeat(40));
    expect(options.headers["x-vyva-product"]).toBe("b2c");
    expect(JSON.parse(options.body)).toEqual({intent:"voice",sdp:"v=0\r\nclient-offer",program_key:"voice-pilot"});
    expect(JSON.stringify(response.body)).not.toContain("s".repeat(40));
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

  it("rejects a Voice session start that bypasses the member's current assignment",async()=>{
    vi.stubEnv("VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS","synthetic-member");
    vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEY","voice-pilot");
    vi.stubEnv("BRAIN_COACH_VOICE_PROVIDER","studio");
    const intent=b2cPreferencesToAssignmentIntent({preferences:{},modePolicy:"voice"});
    vi.mocked(pool.query).mockResolvedValueOnce({rows:[{
      program_key:"bca_3_00000000000040008000000000000123_v",
      state:"active",
      started_at:"2026-12-07T10:00:00.000Z",
      ended_at:null,
      slots:[{kind:"activity",activityKey:"reverse_digits",assignment:{
        id:"00000000-0000-4000-8000-000000000123",
        version:3,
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

    const response=await request(app).post("/api/brain-coach/sessions").send({
      mode:"voice",
      program_key:"voice-pilot",
      device_type:"web",
      client_result_id:"voice-attempt-01",
    });

    expect(response.status).toBe(409);
    expect(response.body.error).toContain("current Brain Coach assignment");
  });

  it("bootstraps a protected Studio Preview without forwarding the share secret",async()=>{
    vi.stubEnv("VYVA_BRAIN_COACH_VOICE_PILOT_USER_IDS","synthetic-member");
    vi.stubEnv("BRAIN_COACH_VOICE_PROGRAM_KEY","voice-pilot");
    vi.stubEnv("BRAIN_COACH_VOICE_PROVIDER","studio");
    vi.stubEnv("VYVA_STUDIO_PRODUCT_COACH_URL","https://studio.vercel.app/api/vyva-product-coach?_vercel_share=temporary-secret");
    vi.stubEnv("VYVA_STUDIO_B2C_TOKEN","s".repeat(40));
    const fetchMock=vi.fn()
      .mockResolvedValueOnce(new Response(null,{status:307,headers:{
        location:"/api/vyva-product-coach",
        "set-cookie":"_vercel_share=session-cookie; Path=/; Secure; HttpOnly",
      }}))
      .mockResolvedValueOnce(new Response(JSON.stringify({sdp:"v=0\r\nstudio-answer"}),{status:200,headers:{"content-type":"application/json"}}));
    vi.stubGlobal("fetch",fetchMock);
    const app=express();
    app.use(express.json());
    app.use((req,_res,next)=>{(req as typeof req & {user:{id:string}}).user={id:"synthetic-member"};next();});
    app.use("/api/brain-coach",brainCoachRouter);

    const response=await request(app).post("/api/brain-coach/voice-offer").send({sdp:"v=0\r\nclient-offer"});

    expect(response.status).toBe(200);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("_vercel_share=temporary-secret");
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({method:"GET",redirect:"manual"});
    const [url,options]=fetchMock.mock.calls[1] as unknown as [URL,{headers:Record<string,string>}];
    expect(String(url)).toBe("https://studio.vercel.app/api/vyva-product-coach");
    expect(options.headers.cookie).toBe("_vercel_share=session-cookie");
    expect(JSON.stringify(options)).not.toContain("temporary-secret");
  });
});
