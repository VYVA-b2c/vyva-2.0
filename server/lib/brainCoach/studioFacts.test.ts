import { describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import { memberCoachFacts } from "./studioFacts.js";
import { developmentCoachEnabled, matchesVoiceBinding, voiceBinding } from "./studioClient.js";

describe("member-scoped Studio coach",()=>{
  it("binds the resolved profile to both the enrollment and session",async()=>{
    const query=vi.fn().mockResolvedValue({rows:[{name:"Memory and Focus",activity_key:"number_trails",mode:"screen",level:2,score:0,accuracy_pct:"0.0"}]});
    const result=await memberCoachFacts({query} as unknown as Pool,"fictional-profile","result");
    const [sql,params]=query.mock.calls[0];
    expect(sql).toContain("mp.profile_id=$1");
    expect(sql).toContain("s.profile_id=$1 and s.member_program_id=e.id");
    expect(params).toEqual(["fictional-profile","result"]);
    expect(result).toMatchObject({programme:"Memory and Focus",score:0,accuracyPercent:0});
  });
  it("requires a development deployment and an explicitly enabled test account",()=>{
    const env={DATABASE_URL:"postgresql://test@db.atrcywgzhbylcwxzgskt.supabase.co/test",VERCEL_ENV:"preview",BC_STUDIO_TEST_SCOPES:"fictional-account",BC_STUDIO_PRODUCT_TOKEN:"test"};
    expect(developmentCoachEnabled(env,"fictional-account")).toBe(true);
    expect(developmentCoachEnabled(env,"another-account")).toBe(false);
    expect(developmentCoachEnabled({...env,DATABASE_URL:"postgresql://test@other.example/test"},"fictional-account")).toBe(false);
    const binding=voiceBinding("test","account","profile-a");
    expect(matchesVoiceBinding(binding,"test","account","profile-a")).toBe(true);
    expect(matchesVoiceBinding(binding,"test","account","profile-b")).toBe(false);
    expect(developmentCoachEnabled({...env,VERCEL_ENV:"production"},"fictional-account")).toBe(false);
  });
});