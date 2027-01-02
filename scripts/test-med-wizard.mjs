// Offline Chromium. No app server, network, credentials or provider access.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await Promise.all(["med.js","public-checkin.js"].map(f=>
  readFile(new URL("../sites/vyva-demo/dist/"+f,import.meta.url),"utf8")));
const browser = await chromium.launch({channel:process.env.MED_TEST_BROWSER || undefined});
try {
  const page = await browser.newPage({offline:true});
  await page.route("**/*",route=>route.abort());
  for (const language of ["en","es","fr","de","pt"]) {
    for (const interval of [false,true]) {
      await page.goto("about:blank");
      await page.setContent("<main></main><article></article>");
      await page.evaluate(({language,interval})=>{
        Object.assign(window,{
          $:s=>document.querySelector(s),onboardingLanguage:language,
          topicsChosen:new Set(),topics:Array(6),health:{},brain:{},wellness:{},concierge:{},
          checkin:{done:true,settings:()=>({canal:"whatsapp",jours:"1",heure:"11:00"})},
          journey:{decorate(){}},wizard:{top(){},rows(){}},personal:{forCheckin:()=>({})},
          tomorrow:()=> "2027-01-01",nice:s=>s,vyvaZone:{id:interval?"Europe/Madrid":"Europe/Paris"},
          contacts:{firstName:()=>"Camille",phone:()=>interval?"+34600000000":"+33600000000",language:()=>language,availability:()=>null},
          sent:[],fetch:async(url,opts)=>{
            sent.push([url,JSON.parse(opts.body)]);
            return {status:202,json:async()=>({status:"pending"})};
          }
        });
      },{language,interval});
      for (const content of source) await page.addScriptTag({content});
      const result=await page.evaluate(async interval=>{
        const box=$("article");
        med.update({frequence:"semaine",jours:"5,1",heures:"17:10,08:15",dose:"private",medicament:"private"});
        if (interval) med.update({frequence:"intervalle",intervalle:"3",debut:"2027-01-02"});
        const invalid=med.update({heures:"01:00,02:00,03:00,04:00,05:00"});
        med.update({action:"confirmer"});
        if(interval)topicsChosen.add(0);
        checkinInvite.render(box);
        const initial=box.innerText;
        const click=()=>$("article .primary").onclick();
        await click();
        if(sent.length)throw Error("Missing consent");
        $("article input").click();
        if(box.querySelectorAll("input[type=checkbox]").length!==1)throw Error("Unexpected offer in Med Manager");
        const zone=vyvaZone.id;
        vyvaZone.id="UTC";
        await click();
        if(sent.length)throw Error("Stale schedule");
        vyvaZone.id=zone;
        await Promise.all([click(),click()]);
        const final=box.innerText;
        location.hash="account-activities";
        topicsChosen.delete(0);
        const active=checkinInvite.active();
        topicsChosen.add(0);
        box.replaceChildren();
        checkinInvite.render(box);
        if(box.querySelector("input[type=checkbox]"))throw Error("Account upgrade offer");
        location.hash="";
        box.replaceChildren();
        checkinInvite.render(box);
        const offer=box.querySelector("input[type=checkbox]");
        if(!offer||offer.checked)throw Error("Non-Med offer must remain optional");
        return {initial,final,invalid,sent,active};
      },interval);
      assert.match(result.invalid,/HH:MM/);
      assert.match(result.initial,/WhatsApp/);
      assert.doesNotMatch(result.initial,/28|50|trial|essai|\bprueba\b|Testphase|Testzeitraum|período de teste|experimental/i);
      if(interval) assert.equal(Object.hasOwn(result.sent[1][1],"trialOfferName"),false);
      assert.match(result.final,/STOP MED/);
      assert.equal(result.sent.length,interval?2:1);
      assert.deepEqual(result.sent[0],["https://v2.vyva.life/api/public/med/confirm",{
        consent:true,language,times:["08:15","17:10"],
        ...(interval?{interval:3,start:"2027-01-02",phone:"+34600000000",timeZone:"Europe/Madrid"}:
          {days:"15",phone:"+33600000000",timeZone:"Europe/Paris"})
      }]);
      assert.match(result.final,/24/);
      assert.doesNotMatch(result.final,/✓/);
      assert.equal(result.active,false);
    }
  }
  console.log("10 offline Med Manager wizard scenarios passed");
} finally { await browser.close(); }
