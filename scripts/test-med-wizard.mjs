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
        const info=box.querySelector('dialog.trialInfo');
        if(!info||info.open||/28|50/.test(initial))throw Error('Trial limits should be separate');
        box.querySelector('.trialLink').click();
        if(!info.open||!info.innerText.includes('VYVA')||!info.innerText.includes('28')||info.innerText.includes('50')!==interval)throw Error('Missing trial terms');
        const opt=info.querySelector('input');
        if(!opt||opt.checked)throw Error('Trial messages must be optional');
        if(interval)opt.click();
        info.querySelector('button').click();
        if(opt.checked!==interval||info.open||sent.length)throw Error('Unexpected consent or submission');
        const click=()=>$("article .primary").onclick();
        await click();
        if(sent.length)throw Error("Missing consent");
        $("article input").click();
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
        return {initial,final,invalid,sent,active};
      },interval);
      assert.match(result.invalid,/HH:MM/);
      assert.doesNotMatch(result.initial,/28|50/);
      assert.doesNotMatch(result.initial,/own 7 days|propre essai|propia prueba|eigene Testphase|experimental próprio/);
      if (interval) assert.equal(result.sent[1][1].trialOfferName,"Camille");
      assert.match(result.initial,/STOP MED/);
      assert.equal(result.sent.length,interval?2:1);
      assert.deepEqual(result.sent[0],["https://v2.vyva.life/api/public/med/confirm",{
        consent:true,language,times:["08:15","17:10"],
        ...(interval?{trialOffers:true,firstName:"Camille",interval:3,start:"2027-01-02",phone:"+34600000000",timeZone:"Europe/Madrid"}:
          {days:"15",phone:"+33600000000",timeZone:"Europe/Paris"})
      }]);
      assert.match(result.final,/24/);
      assert.doesNotMatch(result.final,/✓/);
      assert.equal(result.active,false);
    }
  }
  console.log("10 offline Med Manager wizard scenarios passed");
  const dist = "../sites/vyva-demo/dist/";
  const read = f=>readFile(new URL(dist+f,import.meta.url),"utf8");
  const css = (await Promise.all(["form.css","rhythm.css","mobile.css"].map(read))).join("\n");
  const translate = await read("setup-language.js");
  for (const [locale,title] of Object.entries({
    en:"Trial details & updates",es:"Prueba y avisos",fr:"Essai et notifications",
    de:"Testphase und Hinweise",pt:"Período experimental e avisos"
  })) {
    const view=await browser.newPage({offline:true,viewport:{width:390,height:780}});
    await view.route("**/*",route=>route.abort());
    await view.setContent('<!doctype html><main><article id="journey"></article></main>');
    await view.addStyleTag({content:css});
    await view.addScriptTag({content:translate});
    await view.evaluate(l=>{
      Object.assign(window,{onboardingLanguage:l,wellnessScheduling:true,
        wellness:{done:true,settings:()=>({canal:"appel",tentatives:1,mode:"duo",jours:"1",heure:"10:00"})},
        topicsChosen:new Set([5]),vyvaZone:{id:"Europe/Madrid"},
        contacts:{phone:()=>"+34600000000",firstName:()=>"Alex",language:()=>l==="fr"?"en":"fr",availability:()=>null},
        personal:{forCheckin:()=>({})}});
      refreshSetupLanguage();
    },locale);
    await view.addScriptTag({content:source[1]});
    await view.evaluate(()=>checkinInvite.render(document.querySelector("article")));
    const link=view.locator(".trialLink"),opt=view.locator(".trialInfo input");
    assert.equal(await link.innerText(),title);
    assert.doesNotMatch(await view.locator(".publicSchedule").innerText(),/50 |7 |10 /);
    await link.click();
    assert.match(await view.locator("dialog").innerText(),/50/);
    assert.equal(await opt.isChecked(),false);
    await opt.check();
    await view.keyboard.press("Escape");
    assert(await link.evaluate(el=>document.activeElement===el));
    await view.setViewportSize({width:1024,height:850});
    await link.click();
    assert(await opt.isChecked());
    await opt.uncheck();
    await view.locator(".trialDone").click();
    assert.equal(await link.innerText(),title);
    await view.close();
  }
  console.log("5 offline Wellness summary languages passed");
} finally { await browser.close(); }
