import { describe,expect,it } from "vitest";
import crypto from "node:crypto";
import { chooseHealthFollowup,HEALTH_PHONE_ID,healthInboundMessages,validHealthSignature } from "./vyvaHealthInbound.js";

describe("VYVA health inbound isolation",()=>{
  const payload=(phone=HEALTH_PHONE_ID)=>({object:"whatsapp_business_account",entry:[{changes:[{field:"messages",value:{metadata:{phone_number_id:phone},messages:[{id:"wamid.example",from:"34664338991",timestamp:"1796562000",type:"text",text:{body:"Bonjour, les signes vitaux"}}]}}]}]});
  it("accepts only a valid HMAC over the exact raw body",()=>{
    const raw=Buffer.from(JSON.stringify(payload())); const secret="mock-secret";
    const signature=`sha256=${crypto.createHmac("sha256",secret).update(raw).digest("hex")}`;
    expect(validHealthSignature(raw,signature,secret)).toBe(true);
    expect(validHealthSignature(Buffer.concat([raw,Buffer.from(" ")]),signature,secret)).toBe(false);
    expect(validHealthSignature(raw,signature,"different")).toBe(false);
    expect(validHealthSignature(raw,"sha256=bad",secret)).toBe(false);
    expect(validHealthSignature(raw,signature,"")).toBe(false);
  });
  it("ignores existing numbers and records only the new sender's incoming texts",()=>{
    expect(healthInboundMessages(payload("1471614236036859"))).toEqual([]);
    expect(healthInboundMessages(payload())).toEqual([expect.objectContaining({id:"wamid.example",from:"+34664338991",text:"Bonjour, les signes vitaux"})]);
    expect(healthInboundMessages({object:"page",entry:payload().entry})).toEqual([]);
  });
  it.each([
    ["Bonjour, je souhaite les signes vitaux","en","fr","vitals"],
    ["Hola, quiero saber más sobre los síntomas","fr","es","symptoms"],
    ["Hello, please explain medication reminders","es","en","medication_routines"],
    ["Hallo, ich möchte mehr über Gedächtnis erfahren","fr","de","memory_attention"],
    ["Olá, gostaria de saber sobre sinais vitais","en","pt","vitals"],
  ])("uses the actual reply language for %s",(text,stored,language,module)=>{
    const result=chooseHealthFollowup(text,stored);
    expect(result.language).toBe(language);
    expect(result.templateTitle).toBe(`web_visit_module_${module}_b2c_${language}`);
  });
  it("interprets numbered replies using the previous message, not a global menu",()=>{
    expect(chooseHealthFollowup("2","fr","welcome").templateTitle).toBe("web_visit_module_information_b2c_fr");
    expect(chooseHealthFollowup("2","fr","module_information").templateTitle).toBe("web_visit_module_memory_attention_b2c_fr");
    expect(chooseHealthFollowup("2","fr").templateTitle).toBeNull();
    expect(chooseHealthFollowup("1","fr","welcome").templateTitle).toBe("web_visit_subscription_b2c_fr");
  });
  it("flags unsupported languages, ambiguous intent and opt-outs rather than guessing",()=>{
    expect(chooseHealthFollowup("مرحبا","fr").language).toBe("und");
    expect(chooseHealthFollowup("Bonjour memory and symptoms","fr").templateTitle).toBeNull();
    expect(chooseHealthFollowup("STOP","fr").optOut).toBe(true);
    expect(chooseHealthFollowup("STOP","fr").templateTitle).toBeNull();
  });
  it.each(["fr","en","es","de","pt"])("routes closed menus and unmatched replies in %s without sending",language=>{
    const menu={version:2 as const,kind:"module_details",choices:{"1":"subscription","2":"module_information","3":"human_review"},unmatched:"human_review" as const};
    expect(chooseHealthFollowup("1",language,menu).templateTitle).toBe(`web_visit_subscription_b2c_${language}`);
    expect(chooseHealthFollowup("2",language,menu).templateTitle).toBe(`web_visit_module_information_b2c_${language}`);
    expect(chooseHealthFollowup("3",language,menu).reasons).toContain("human_review_requested");
    for(const text of ["2 and 3","99","change my medication please","tell me everything"]){
      expect(chooseHealthFollowup(text,language,menu).templateTitle).toBeNull();
      expect(chooseHealthFollowup(text,language,menu).reasons).toContain("unmatched_closed_choice");
    }
  });
  it.each([["Combien ca coute?","fr"],["¿Cuánto cuesta?","es"],["How much does it cost?","en"],["Was kostet das?","de"],["Quanto custa?","pt"]])("recognises the bounded price question %s",(text,language)=>{
    expect(chooseHealthFollowup(text,"en").templateTitle).toBe(`web_visit_subscription_b2c_${language}`);
  });
  it("routes plan selections and custom requests without inventing checkout links",()=>{
    const menu={version:2 as const,kind:"subscription",choices:{"1":"plan_selected_essential","2":"plan_selected_plus","3":"plan_selected_premium","4":"custom_review","5":"human_review"},unmatched:"human_review" as const};
    expect(chooseHealthFollowup("Plus","fr",menu).templateTitle).toBe("web_visit_plan_selected_plus_b2c_fr");
    expect(chooseHealthFollowup("4","fr",menu).reasons).toContain("custom_plan_requested");
    expect(chooseHealthFollowup("I want Plus but can you change the price?","fr",menu).templateTitle).toBeNull();
  });
});
