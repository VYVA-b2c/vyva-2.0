// Bundle the actual authenticated parent with fake identity and API adapters.
// Both origins are intercepted in an offline context. No external traffic.
import { build } from "esbuild";
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const {outputFiles}=await build({
  stdin:{contents:`import {createRoot} from "react-dom/client";
    import Activities from "./src/pages/settings/AccountActivities";
    createRoot(document.querySelector("main")).render(<Activities/>);`,
    loader:"tsx",resolveDir:process.cwd()},
  bundle:true,write:false,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{name:"offline",setup(b){
    b.onResolve({filter:/^(@\/|react-router-dom)/},args=>({path:args.path,namespace:"test"}));
    b.onLoad({filter:/.*/,namespace:"test"},()=>({contents:`
      export const Link="a", getToken=()=>"test", apiFetch=window.apiFetch;
      export const useAuth=()=>({user:{id:"actor",activeProfileId:"profile",activeProfileRole:"elder"}});
      export const useLanguage=()=>({language:window.lang});
    `}));
  }}]
});
const files=await Promise.all(["med.js","account-profile.js"].map(f=>readFile(new URL("../sites/vyva-demo/dist/"+f,import.meta.url),"utf8")));
const browser=await chromium.launch({channel:process.env.MED_TEST_BROWSER||undefined});
try {
  const page=await browser.newPage({offline:true});
  page.setDefaultTimeout(5000);
  const app="https://v2.vyva.life", child="https://vyva-demo.mokadigital.chatgpt.site";
  await page.route("**/*",route=>{
    const url=route.request().url();
    if(url===app+"/")return route.fulfill({contentType:"text/html",body:"<main></main>"});
    if(url===child+"/")return route.fulfill({contentType:"text/html",body:`<main></main><article></article>
      <script>
      const $=s=>document.querySelector(s),topicsChosen=new Set(),topics=Array(6),
        concierge={},health={},checkin={},brain={},wellness={},journey={decorate(){}},
        wizard={top(){},rows(){}},vyvaZone={id:"Europe/Paris"},contacts={
          prefill:data=>{window.lang=data.language;window.loaded=data},language:()=>window.lang};
      </script><script>${files[0]}</script><script>${files[1]}</script>`});
    return route.abort();
  });
  for(const lang of ["free","en","fr","es","pt","de"]){
    await page.goto(app);
    // The catalogue follows the active profile, independently of interface language or paid access.
    const medicineCountry = ({free:"FR", en:"DE", fr:"ES", es:"FR", pt:"", de:"ES"})[lang];
    await page.evaluate(({lang, medicineCountry})=>{
      window.lang=lang;
      window.sent=[];
      window.apiFetch=async (path,options)=>{
        if(options.headers["X-VYVA-Profile"]!=="profile")throw Error("profile");
        if(path==="/api/profile/companion")return Response.json({revision:"interests",language:lang,medicineCountry});
        if(path!==(options.method==="POST"?"/api/account/activities/med/confirm":"/api/profile/med")||lang==="free")return new Response(null,{status:403});
        if(options.method!=="POST")return Response.json({revision:"c".repeat(64),lastFour:"1234"});
        sent.push(JSON.parse(options.body));
        return Response.json({status:"pending"},{status:202});
      };
    },{lang, medicineCountry});
    await page.addScriptTag({content:outputFiles[0].text});
    const frame=page.frameLocator("iframe");
    await frame.locator("main").waitFor({state:"attached"});
    const childFrame=page.frames().find(f=>new URL(f.url()).origin===child);
    await childFrame.waitForFunction(()=>window.accountProfile);
    assert.equal(await childFrame.evaluate(()=>window.accountProfile.paidMed),lang!=="free");
    assert.equal(await childFrame.evaluate(()=>window.accountProfile.medicineCountry),
      ["ES","FR"].includes(medicineCountry) ? medicineCountry : "");
    if(lang==="free")continue;
    await childFrame.evaluate(()=>{
      if(JSON.stringify(window.loaded).includes("c".repeat(64)))throw Error("Leaked subscription binding");
      med.update({frequence:"semaine",jours:"1,4",heures:"17:30,09:00",dose:"private",medicament:"private"});
      med.update({action:"confirmer"});
      window.accountProfile.reviewMed($("article"));
    });
    const button=frame.locator("article button");
    page.once("dialog",d=>d.dismiss());
    await button.click();
    await childFrame.waitForFunction(()=>!document.querySelector("article button").disabled);
    assert.deepEqual(await page.evaluate(()=>sent),[]);
    page.once("dialog",d=>d.accept());
    await button.click();
    await childFrame.waitForFunction(()=>document.querySelector("article [role=status]").textContent);
    assert.deepEqual(await page.evaluate(()=>sent),[{revision:"c".repeat(64),times:["09:00","17:30"],
      days:"14",timeZone:"Europe/Paris",language:lang,consent:true}]);
    assert(await button.isDisabled());
  }
  console.log("Account bridge passed in five languages plus free profile");
} finally { await browser.close(); }
