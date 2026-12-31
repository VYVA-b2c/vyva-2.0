import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { wellnessPlan } from "../../server/lib/wellnessSchedule.mjs";

const root = fileURLToPath(new URL("./dist/", import.meta.url));
const screenshots = resolve(process.argv[2] ?? "test-results/demo-bien-etre");
const reference = process.env.WELLNESS_BASE_REF ?? "main";
const baseline = new Map(["brain.js", "wellness.js", "form.css"].map(name => [
  name, execFileSync("git", ["show", reference + ":sites/vyva-demo/dist/" + name], { maxBuffer: 8 * 1024 * 1024 }),
]));
const mime = {
  ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".css":"text/css; charset=utf-8",
  ".svg":"image/svg+xml", ".png":"image/png", ".jpg":"image/jpeg", ".woff2":"font/woff2",
};
const calls = [];
const server = createServer(async (req,res) => {
  const request = new URL(req.url,"http://127.0.0.1");
  if (request.pathname.startsWith("/api/")) {
    calls.push(request.pathname);
    res.writeHead(404).end();
    return;
  }
  const old = request.pathname.startsWith("/baseline/");
  const name = decodeURIComponent(request.pathname.replace(/^\/(?:baseline\/)?/,"")) || "index.html";
  const path = resolve(root,name);
  if (!path.startsWith(resolve(root)+sep)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const file = (old ? baseline.get(name) : undefined) ?? await readFile(path);
    res.writeHead(200,{"Content-Type":mime[extname(path)] ?? "application/octet-stream"}).end(file);
  } catch {
    res.writeHead(404).end();
  }
});

const now = new Date("2029-01-03T08:30:00Z");
const screens = ["mode","position","jeux","horaire","dates","contact","ok"];
await mkdir(screenshots,{recursive:true});
await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
const origin = "http://127.0.0.1:"+server.address().port;
const browser = await chromium.launch();
const errors = [];

async function pageAt(width=1280, old=false, onDemandOnly=false) {
  const context = await browser.newContext({viewport:{width,height:900},locale:"fr-FR",timezoneId:"Europe/Paris",serviceWorkers:"block"});
  await context.routeWebSocket("**/*",route => route.close());
  await context.route("**/*",route => {
    const url = new URL(route.request().url());
    if (url.pathname==="/api/public/wellness/confirm") {
      calls.push(url.pathname);
      return route.abort();
    }
    return url.origin===origin ? route.continue() : route.abort();
  });
  // Keep the existing unscheduled fallback checks separate from the shipped configuration.
  if(onDemandOnly){
    const script=await readFile(resolve(root,"wellness.js"),"utf8");
    assert.match(script,/^const wellnessScheduling=true$/m);
    await context.route(origin+"/wellness.js*",route=>route.fulfill({
      contentType:"application/javascript",body:script.replace("const wellnessScheduling=true","const wellnessScheduling=false"),
    }));
  }
  const page = await context.newPage();
  page.setDefaultTimeout(4500);
  page.on("pageerror",error => errors.push(error.message));
  await page.clock.install({time:now});
  await page.goto(origin+(old?"/baseline/":"/"));
  return page;
}

const box = page => page.locator("#wellness");
const choose = (page,key,value) => box(page).locator('button[data-key="'+key+'"][data-v="'+value+'"]').click();
const proceed = page => box(page).locator("[data-next]").click();
const current = page => box(page).getAttribute("data-screen");
const settings = page => page.evaluate(() => wellness.settings());
const hear = (page,phrase) => page.evaluate(text => wellnessHeard(text),phrase);
const selectName = (page,name) => page.frameLocator("#activities56").getByRole("button",{name:new RegExp(name,"i")});

async function assertCreamPanel(page,screenshot,screen) {
  const rgba=await page.locator(".shell").evaluate(async (card,png)=>{
    const image=new Image();
    image.src="data:image/png;base64,"+png;
    await image.decode();
    const rect=card.getBoundingClientRect();
    const canvas=document.createElement("canvas");
    canvas.width=1;
    canvas.height=1;
    const context=canvas.getContext("2d");
    context.drawImage(image,Math.floor(rect.left+scrollX+rect.width*.16),Math.floor(rect.bottom+scrollY-12),1,1,0,0,1,1);
    return [...context.getImageData(0,0,1,1).data];
  },screenshot.toString("base64"));
  assert.deepEqual(rgba,[255,240,214,255],"Desktop cream panel reaches the card bottom on "+screen);
}

async function welcome(page,language="fr") {
  const landing = page.frameLocator("#welcome59");
  await landing.locator("#lang").selectOption(language);
  await landing.locator("#explore").click();
}
async function pick(page,{withBrain=false}={}) {
  await welcome(page);
  const picker = page.frameLocator("#activities56");
  if (withBrain) await selectName(page,"Jeux de mémoire").click();
  await picker.locator('button[data-id="wellness"]').click();
  await picker.locator("#next").click();
}
async function open(page) {
  await pick(page);
  await box(page).waitFor();
  assert.equal(await current(page),"mode");
}

async function walkthrough(page,{mode="duo",position="appui",channel="appel",capture,stopAtContact=false}={}) {
  const check = async step => {
    assert.equal(await current(page),step);
    const expected = screens.filter(key=>(key!=="contact"||step==="contact")&&(key!=="position"||step!=="mode"&&mode!=="voix"));
    assert.equal(await box(page).getByRole("progressbar").getAttribute("aria-valuemax"),String(expected.length));
    assert.equal(await box(page).getByRole("progressbar").getAttribute("aria-valuenow"),String(expected.indexOf(step)+1));
    assert.ok(await box(page).locator("h2").evaluate(el=>el===document.activeElement));
    if(capture&&step!=="mode")await capture(step);
  };
  const expectedExercises=[];
  await check("mode");
  assert.ok(await box(page).locator("[data-next]").isDisabled());
  await choose(page,"mode",mode);
  if(capture)await capture("mode");
  await proceed(page);
  if(mode!=="voix"){
    await check("position");
    assert.ok(await box(page).locator("[data-next]").isDisabled());
    await choose(page,"position",position);
    if(position!=="assis")assert.ok(await box(page).locator(".wellSafety").isVisible());
    if(capture)await capture("position");
    await proceed(page);
  }
  await check("jeux");
  if(mode!=="ecran"){
    await choose(page,"jeux","garden");
    expectedExercises.push("garden");
  }
  if(mode==="duo"){
    await proceed(page);
    assert.equal(await current(page),"jeux");
    assert.ok(await box(page).locator('[data-mode="ecran"][aria-pressed=true]').isVisible());
    assert.ok(await box(page).locator("[data-next]").isDisabled());
  }
  if(mode!=="voix"){
    const id=position==="assis"?"chair-yoga":"tai-chi";
    await choose(page,"jeux",id);
    expectedExercises.push(id);
  }
  if(capture)await capture("jeux");
  await proceed(page);
  assert.equal(await box(page).locator('[data-key="duree"],[data-key="rythme"]').count(),0);
  await check("horaire");
  await choose(page,"jours","quotidien");
  await choose(page,"heure","10:00");
  if(capture)await capture("horaire");
  await proceed(page);
  await check("dates");
  await choose(page,"debut","2029-01-03");
  await choose(page,"fin","28");
  if(capture)await capture("dates");
  await proceed(page);
  await check("ok");
  assert.equal((await settings(page)).canal,mode==="ecran"?"whatsapp":"appel");
  await box(page).locator('[data-edit="contact"]').click();
  await check("contact");
  await choose(page,"canal",channel);
  if(capture)await capture("contact");
  if(stopAtContact)return;
  await proceed(page);
  await check("ok");
  const session=box(page).locator(".wellRecap article").filter({has:page.getByRole("heading",{name:"Votre séance",exact:true})});
  const detail=mode==="voix"?"En position assise.":{
    assis:"Vidéos\u00a0: en position assise.",
    appui:"Vidéos\u00a0: debout avec appui.",
    mixte:"Vidéos\u00a0: assises ou debout avec appui.",
  }[position];
  assert.ok((await session.textContent()).includes(detail), "Recap displays the exact position detail");

  const saved=await settings(page);
  assert.deepEqual(saved,{
    mode,position:mode==="voix"?"assis":position,jeux:expectedExercises,rythme:"modere",
    jours:"1234567",heure:"10:00",debut:"2029-01-03",fin:"2029-01-30",canal:channel,
    ...(channel==="appel"?{tentatives:"3",delai:"10"}:{}),
  });
  const plan=wellnessPlan({...saved,phone:"+34600000000",language:"fr",consent:true},+now);
  assert.ok(plan,"Shared validator accepts the browser settings");
  assert.equal(plan.mode,{voix:"voice",ecran:"touch",duo:"dual"}[mode]);
  assert.equal(plan.position,{assis:"seated",appui:"supported_standing",mixte:"both"}[saved.position]);
  assert.equal(plan.channel,channel==="appel"?"phone":"whatsapp");
  assert.equal(plan.pace,"gentle");
  assert.ok(!Object.hasOwn(plan,"minutes"));
  assert.deepEqual(plan.games,expectedExercises);
  assert.deepEqual(plan.days,[1,2,3,4,5,6,7]);
  assert.equal(plan.time,"10:00");
  assert.equal(plan.start,"2029-01-03");
  assert.equal(plan.end,"2029-01-30");
  assert.equal(plan.retries,channel==="appel"?2:0);
  assert.equal(plan.delay,channel==="appel"?10:0);
}

try {
  for(const mode of ["ecran","duo"]){
    const changedMode=await pageAt(390);
    await open(changedMode);
    await choose(changedMode,"mode",mode);
    await proceed(changedMode);
    assert.equal(await current(changedMode),"position");

    await changedMode.evaluate(()=>journey.voiceUpdate(5,{mode:"voix"}));
    assert.equal(await current(changedMode),"jeux");
    assert.equal((await settings(changedMode)).position,"assis");
    assert.equal(await box(changedMode).getByRole("progressbar").getAttribute("aria-valuenow"),"2");
    assert.equal(await box(changedMode).getByRole("progressbar").getAttribute("aria-valuemax"),"5");
    assert.equal(await box(changedMode).locator('[data-key="position"]').count(),0);
    assert.equal(await box(changedMode).locator('[data-key="jeux"][data-v="tai-chi"]').count(),0);
    await choose(changedMode,"jeux","garden");
    await proceed(changedMode);
    assert.equal(await current(changedMode),"horaire");
    await changedMode.context().close();
  }

  const descriptions={
    fr:"VYVA vous guide au téléphone.",
    en:"VYVA guides you by phone.",
    es:"VYVA le guía por teléfono.",
    de:"VYVA leitet Sie am Telefon an.",
    pt:"A VYVA orienta os seus exercícios por telefone.",
  };
  const dateLabels={
    fr:["fr-FR","Première séance : "],
    en:["en-GB","First session: "],
    es:["es-ES","Primera sesión: "],
    de:["de-DE","Erste Einheit: "],
    pt:["pt-PT","Primeira sessão: "],
  };
  for(const [language,voiceDescription] of Object.entries(descriptions)){
    const localized=await pageAt(390);
    await welcome(localized,language);
    const picker=localized.frameLocator("#activities56");
    await picker.locator('button[data-id="wellness"]').click();
    await picker.locator("#next").click();
    const cardCopy=box(localized).locator(".wellChoice small");
    const modeCopy=await cardCopy.allTextContents();
    assert.equal(modeCopy.length,3);
    assert.equal(modeCopy[0],voiceDescription,language+" voice description");
    if(language!=="fr")assert.ok(modeCopy.every(s=>!/vous|vidéos|D’abord/i.test(s)),language+" mode descriptions");

    await choose(localized,"mode","duo");
    await proceed(localized);
    assert.equal(await current(localized),"position");
    if(language!=="fr")assert.ok((await cardCopy.allTextContents()).every(s=>!/Sur une chaise|Près d’un|Vous choisissez/.test(s)),language+" position descriptions");
    await choose(localized,"position","mixte");
    await proceed(localized);
    await choose(localized,"jeux","garden");
    if(language!=="fr")assert.ok((await cardCopy.allTextContents()).every(s=>!/Une voix|Une pause|Des gestes/.test(s)),language+" exercise descriptions");
    await proceed(localized);
    await choose(localized,"jeux","tai-chi");
    await proceed(localized);
    assert.equal(await box(localized).locator('[data-key="rythme"]').count(),0);
    assert.equal(await box(localized).locator('[data-key="duree"]').count(),0);
    assert.equal(await current(localized),"horaire");
    assert.equal((await settings(localized)).rythme,"modere");
    await choose(localized,"jours","weekend");
    await choose(localized,"heure","10:00");
    await proceed(localized);
    const [locale,sessionLabel]=dateLabels[language];
    // Compare against the browser's locale rules. Node may ship a different ICU version.
    const formatDate=iso=>localized.evaluate(([locale,date])=>
      new Intl.DateTimeFormat(locale,{weekday:"short",day:"numeric",month:"short",year:date.startsWith("2029-")?undefined:"numeric",timeZone:"UTC"})
        .format(new Date(date+"T12:00:00Z")),[locale,iso]);
    const preview=box(localized).locator("[data-first-session]");
    async function assertSession(session){
      assert.equal(await preview.count(),1);
      assert.equal(await preview.textContent(),sessionLabel+await formatDate(session));
      assert.equal(await box(localized).locator("[data-start-date],button [data-first-session]").count(),0);
    }
    assert.equal(await box(localized).locator('button[data-key="debut"][data-v="2029-01-17"]').count(),0);
    const tomorrowCard=box(localized).locator('[data-key="debut"][data-v="2029-01-04"]');
    assert.equal(await preview.count(),0);
    await tomorrowCard.click();
    await assertSession("2029-01-06");
    assert.equal((await settings(localized)).debut,"2029-01-04");
    await box(localized).locator('[data-custom="debut"]').click();
    const customDate=box(localized).locator('input[data-key="debut"]');
    await customDate.fill("2029-01-17");
    assert.equal((await settings(localized)).debut,"2029-01-17");
    await assertSession("2029-01-20");
    await customDate.fill("2029-01-06");
    await assertSession("2029-01-06");
    await customDate.fill("2029-01-08");
    await assertSession("2029-01-13");
    await customDate.fill("2029-12-31");
    await assertSession("2030-01-05");
    await customDate.fill("");
    assert.equal(await preview.count(),0);
    await tomorrowCard.click();
    await choose(localized,"fin","28");
    await proceed(localized);
    assert.equal(await current(localized),"ok");
    assert.equal((await settings(localized)).canal,"appel");
    await box(localized).locator('[data-edit="contact"]').click();
    assert.equal(await current(localized),"contact");
    if(language!=="fr")assert.ok((await cardCopy.allTextContents()).every(s=>!/VYVA vous/.test(s)),language+" contact descriptions");
    await choose(localized,"canal","whatsapp");
    await proceed(localized);
    assert.equal(await current(localized),"ok");
    assert.ok(!(await localized.evaluate(()=>wellness.recapRows().some(row=>["rythme","duree"].includes(row.key)))));
    assert.equal(await box(localized).locator(".wellRecap [data-first-session]").textContent(),
      sessionLabel+await formatDate("2029-01-06"));
    if(language!=="fr")assert.doesNotMatch(await box(localized).locator(".wellRecap").textContent(),/À partir du|debout avec appui|janvier|Votre séance/);
    const warning=await box(localized).locator(".wellSafety").textContent();
    assert.doesNotMatch(warning,/\b(15|112)\b/);
    assert.ok(warning.includes({fr:"services d’urgence locaux",en:"local emergency services",es:"servicios de emergencia locales",de:"örtliche Notrufnummer",pt:"serviços de emergência locais"}[language]));
    if(language==="de")assert.match(await box(localized).locator(".wellRecap").textContent(),/im Sitzen oder im Stehen mit Halt/);
    assert.equal(await localized.evaluate(()=>wellnessScheduling && checkinInvite.active()),true);
    assert.equal(await box(localized).locator(".wellnessNote").count(),0);
    await proceed(localized);
    const contact=localized.locator('#journey [data-contact="telephone"]');
    await contact.waitFor({timeout:5000});
    assert.equal(await localized.locator(".prefs").count(),0);
    await localized.evaluate(()=>journey.profileAction({action:"ouvrir",section:"profil"}));
    assert.ok(await contact.isVisible());
    assert.equal(await localized.locator(".practiceLinks a").count(),0);
    await localized.evaluate(()=>{
      contacts.prefill({nickname:"Alex",language:"fr"});
      contacts.update({telephone:"+34600000000"});
    });
    const panel=localized.locator("#journey .publicSchedule");
    await panel.locator("button.primary").waitFor();
    assert.ok(await panel.locator("button.primary").isEnabled());
    assert.equal(await localized.evaluate(()=>contacts.language()),"fr");
    const [trial,limits,offer,previewLabel]={
      en:["One free 7-day","10 voice minutes","Send me two personalised","Private preview"],
      fr:["Un seul essai","10 minutes d’appel","Je souhaite recevoir deux","Aperçu privé"],
      es:["Una sola prueba","10 minutos de llamadas","Quiero dos","Vista previa privada"],
      de:["Eine kostenlose","10 Gesprächsminuten","Ich möchte zwei","Private Vorschau"],
      pt:["Um único período","10 minutos de chamadas","Quero duas","Pré-visualização privada"]
    }[language];
    const details=panel.locator(".trialLink"), info=panel.locator("dialog.trialInfo");
    assert.ok(!await info.isVisible());
    for(const copy of [trial,limits,offer])assert.ok(!(await panel.innerText()).includes(copy));
    await details.click();
    assert.ok(await info.isVisible());
    for(const copy of [trial,limits,offer])assert.ok((await info.innerText()).includes(copy),language+" "+copy);
    assert.ok(!await info.locator("input").isChecked());
    await info.locator("input").check();
    await localized.keyboard.press("Escape");
    assert.ok(await details.evaluate(el=>document.activeElement===el));
    await details.click();
    assert.ok(await info.locator("input").isChecked());
    await info.locator("input").uncheck();
    await info.locator(".trialDone").click();
    assert.ok(!await panel.locator("input[type=checkbox]").first().isChecked());
    const isolated=await localized.evaluate(()=>{
      const meta=document.createElement("meta");
      meta.httpEquiv="Content-Security-Policy";
      meta.content="connect-src 'none'";
      document.head.append(meta);
      const root=document.createElement("div");
      checkinInvite.render(root);
      return [root.querySelector("button.primary").disabled,root.querySelector("[role=status]").textContent];
    });
    assert.ok(isolated[0]&&isolated[1].startsWith(previewLabel));
    assert.equal(await localized.evaluate(()=>!!window.accountProfile||personal.hasProfile),false);
    assert.ok(!calls.includes("/api/profile/companion"));
    await localized.locator('#journey [data-activity="5"]').waitFor({state:"attached",timeout:5000});
    assert.equal(await localized.locator("#journey .prefCard").count(),0);
    // Companion added alongside Wellness still gets its optional profile, once.
    await localized.evaluate(()=>{
      journey.voiceUpdate(0,{canal:"whatsapp",jours:"1",heure:"10:00"});
      journey.voiceUpdate(0,{action:"confirmer"});
    });
    const profile=localized.locator(".prefs [data-prefnext]");
    await profile.waitFor({timeout:5000});
    assert.equal(await localized.locator(".prefs input, .prefs textarea").count(),0);
    await localized.locator('.prefs [data-pickpref="musique"]').click();
    await profile.click();
    assert.deepEqual(await localized.evaluate(()=>personal.forCheckin().profil.sujets),["musique"]);
    assert.equal(await localized.locator("#journey .prefCard").count(),1);
    assert.equal(await localized.evaluate(()=>checkinInvite.active()),true);
    assert.equal(await localized.locator(".prefs").count(),0);
    await localized.evaluate(()=>journey.voiceUpdate(0,{action:"fermer"}));
    assert.equal(await localized.locator("#journey .prefCard").count(),0);
    assert.equal(await localized.locator('#journey [data-activity="5"]').count(),1);
    assert.equal(await localized.evaluate(()=>wellness.done && checkinInvite.active()),true);
    await localized.context().close();
  }

  for(const language of ["en","fr","es","pt","de"]){
    const page=await pageAt(390);
    await welcome(page,language);
    const picker=page.frameLocator("#activities56");
    await picker.locator('.card[data-id="check"]').click();
    await picker.locator("#next").click();
    await page.evaluate(()=>{
      journey.voiceUpdate(0,{canal:"whatsapp",jours:"1",heure:"10:00"});
      journey.voiceUpdate(0,{action:"confirmer"});
    });
    await page.locator(".prefs [data-prefnext]").click();
    const tel=page.locator("#userPhone"),next=page.locator("#journey .contactNav .medok");
    await tel.fill("+447700900000");
    assert.ok(await next.isDisabled());
    await page.locator("#journey-telephone-msg").filter({hasText:"+33"}).waitFor();
    assert.equal(await tel.getAttribute("aria-invalid"),"true");
    for(const [input,number] of [["0033612345678","+33612345678"],["06 12 34 56 78","+33612345678"],["+34600000000","+34600000000"],["600000000","+34600000000"]]){
      await tel.fill(input);
      assert.ok(await next.isEnabled(),input);
      assert.equal(await page.evaluate(()=>contacts.phone()),number);
    }
    await tel.fill("1234");
    await tel.blur();
    assert.ok(await next.isDisabled());
    await tel.fill("+33612345678");
    await next.click();
    await page.locator("#journey .publicSchedule button.primary").waitFor();
    assert.equal(await page.evaluate(()=>contacts.phone()),"+33612345678");
    await page.context().close();
  }

  const contactMode=await pageAt(390);
  await open(contactMode);
  await walkthrough(contactMode,{mode:"voix",channel:"whatsapp",stopAtContact:true});
  const contactPlan=await settings(contactMode);
  await contactMode.evaluate(()=>journey.voiceUpdate(5,{mode:"ecran"}));
  assert.equal(await current(contactMode),"contact");
  await proceed(contactMode);
  assert.equal(await current(contactMode),"position");
  assert.equal(await box(contactMode).locator(".wellRecap").count(),0);
  await choose(contactMode,"position","appui");
  await proceed(contactMode);
  assert.equal(await current(contactMode),"jeux");
  await choose(contactMode,"jeux","tai-chi");
  await proceed(contactMode);
  assert.equal(await current(contactMode),"ok");
  assert.deepEqual(await settings(contactMode),{...contactPlan,mode:"ecran",position:"appui",jeux:["tai-chi"]});
  await contactMode.context().close();

  const recapMode=await pageAt(390);
  await open(recapMode);
  await walkthrough(recapMode,{mode:"voix",channel:"whatsapp"});
  const voicePlan=await settings(recapMode);
  await recapMode.evaluate(()=>journey.voiceUpdate(5,{mode:"ecran"}));
  assert.equal(await current(recapMode),"position");
  assert.equal((await settings(recapMode)).position,undefined);
  assert.equal(await box(recapMode).locator("h2").evaluate(el=>el===document.activeElement),true);
  await choose(recapMode,"position","appui");
  await proceed(recapMode);
  assert.equal(await current(recapMode),"jeux");
  await choose(recapMode,"jeux","tai-chi");
  await proceed(recapMode);
  assert.equal(await current(recapMode),"ok");
  assert.deepEqual(await settings(recapMode),{...voicePlan,mode:"ecran",position:"appui",jeux:["tai-chi"]});
  assert.match(await box(recapMode).locator(".wellRecap").textContent(),/debout avec appui/);
  await recapMode.context().close();

  for(const width of [1280,390,320,768]){
    const page=await pageAt(width,false,true);
    await open(page);
    let portraitHeight;
    await walkthrough(page,{position:width===1280?"mixte":"appui",capture:async step=>{
      const dimensions=await page.evaluate(()=>({
        page:document.documentElement.scrollWidth,
        viewport:innerWidth,
        portrait:document.querySelector(".portrait").getBoundingClientRect().height,
        small:[...document.querySelectorAll("#wellness button,#wellness input")].filter(el=>el.getClientRects().length&&el.getBoundingClientRect().height<44).length,
      }));
      assert.ok(dimensions.page<=dimensions.viewport,width+"px overflow at "+step);
      assert.equal(dimensions.small,0,width+"px undersized controls at "+step);
      portraitHeight??=dimensions.portrait;
      assert.equal(dimensions.portrait,portraitHeight,"Portrait height stays stable");
      if(width===390||width===1280){
        const screenshot=await page.screenshot({path:resolve(screenshots,width+"-"+(screens.indexOf(step)+1)+"-"+step+".png"),fullPage:true,scale:"css"});
        if(width===1280&&["jeux","contact","ok"].includes(step))await assertCreamPanel(page,screenshot,step);
      }
      await page.locator("#size").click();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
        [...document.querySelectorAll("#wellness button,#wellness input")].every(el=>{
          if(!el.getClientRects().length)return true;
          const rect=el.getBoundingClientRect();
          return rect.left>=0&&rect.right<=innerWidth;
        })),width+"px A+ overflow at "+step);
      await page.locator("#size").click();
    }});
    if(width===390||width===1280){
      const recap=box(page).locator(".wellRecap");
      for(const [section,key] of [["Quand","horaire"],["Votre séance","mode"],["Vos exercices","jeux"],["Pour vous prévenir","contact"]]){
        await recap.locator("article").filter({has:page.getByRole("heading",{name:section,exact:true})}).getByRole("button",{name:/^Modifier/}).click();
        assert.equal(await current(page),key);
        assert.equal(await box(page).locator("[data-next]").textContent(),"Enregistrer");
        if(key==="jeux")await box(page).locator('[data-mode="ecran"]').click();
        await proceed(page);
        assert.equal(await current(page),"ok");
      }
      await box(page).locator('[data-edit="dates"]').click();
      assert.equal(await current(page),"dates");
      await proceed(page);
      await box(page).locator('[data-edit="position"]').click();
      await choose(page,"position","assis");
      await proceed(page);
      assert.equal(await current(page),"jeux");
      assert.deepEqual((await settings(page)).jeux,["garden"]);
      await box(page).locator('[data-mode="ecran"]').click();
      await choose(page,"jeux","chair-yoga");
      await proceed(page);
      await box(page).locator('[data-edit="contact"]').click();
      await choose(page,"tentatives","1");
      assert.ok(!(await settings(page)).delai);
      await choose(page,"canal","whatsapp");
      assert.ok(!(await settings(page)).tentatives);
      assert.ok(!(await settings(page)).delai);
      await choose(page,"canal","appel");
      assert.equal((await settings(page)).tentatives,"3");
      assert.equal((await settings(page)).delai,"10");
      await proceed(page);
      const exerciseCount=width===1280?await page.evaluate(()=>{
        const jeux=wellnessCatalog.filter(([, ,mode, ,position])=>mode==="voix"||!position||position==="assis").map(([id])=>id);
        wellness.update({jeux});
        return jeux.length;
      }):2;
      await proceed(page);
      await page.getByRole("heading",{name:"Mon programme bien-être",exact:true}).waitFor();
      assert.equal(await page.locator(".practiceLinks a").count(),exerciseCount);
      if(width===1280){
        const screenshot=await page.screenshot({path:resolve(screenshots,"1280-9-final.png"),fullPage:true,scale:"css"});
        await assertCreamPanel(page,screenshot,"the Wellness-only final page");
      }
      assert.equal(await page.evaluate(()=>wellnessScheduling),false);
    }
    await page.context().close();
  }

  for(const [mode,positions] of [["voix",["assis"]],["ecran",["assis","appui","mixte"]],["duo",["assis","appui","mixte"]]]){
    for(const position of positions)for(const channel of ["appel","whatsapp"]){
      const page=await pageAt(390);
      await open(page);
      await walkthrough(page,{mode,position,channel, ...(mode==="voix"&&channel==="appel"?{
        capture:async step=>page.screenshot({path:resolve(screenshots,"390-voice-"+(screens.indexOf(step)+1)+"-"+step+".png"),fullPage:true})
      }:{})});
      await page.context().close();
    }
  }

  const zoned=await pageAt(390,false,true);
  await open(zoned);
  await choose(zoned,"mode","voix");
  await proceed(zoned);
  await choose(zoned,"jeux","garden");
  await proceed(zoned);
  assert.equal(await box(zoned).locator('[data-key="rythme"]').count(),0);
  assert.equal(await current(zoned),"horaire");
  await choose(zoned,"jours","quotidien");
  await choose(zoned,"heure","10:00");
  await box(zoned).locator("[data-zone]").getByRole("button",{name:/^Modifier/}).click();
  const zoneDialog=zoned.getByRole("dialog",{name:"Fuseau horaire de toutes les activités"});
  await zoneDialog.getByRole("searchbox",{name:"Rechercher une ville"}).fill("Kathmandu");
  await zoneDialog.getByRole("button",{name:"Kathmandu · Asia",exact:true}).click();
  assert.equal(await zoned.evaluate(()=>vyvaZone.id),"Asia/Kathmandu");
  await proceed(zoned);
  assert.equal(await box(zoned).locator('[data-key="debut"][data-v="2029-01-03"]').count(),0);
  await choose(zoned,"debut","2029-01-04");
  await choose(zoned,"fin","7");
  await proceed(zoned);
  assert.equal(await current(zoned),"ok");
  assert.equal((await settings(zoned)).canal,"appel");
  await box(zoned).locator('[data-edit="contact"]').click();
  await choose(zoned,"canal","whatsapp");
  await proceed(zoned);
  assert.match(await box(zoned).locator(".wellRecap").textContent(),/Kathmandu/);
  await proceed(zoned);
  await zoned.getByRole("heading",{name:"Mon programme bien-être",exact:true}).waitFor();
  await zoned.locator('[data-delivery="wellness"]').click();
  assert.equal(await current(zoned),"contact");
  await zoned.context().close();

  const desktopVoice=await pageAt(1280);
  await open(desktopVoice);
  await walkthrough(desktopVoice,{mode:"voix",capture:async step=>desktopVoice.screenshot({
    path:resolve(screenshots,"1280-voice-"+(screens.indexOf(step)+1)+"-"+step+".png"),fullPage:true
  })});
  await desktopVoice.context().close();

  const late=await pageAt(390,false,true);
  await open(late);
  await hear(late,"par la voix");
  assert.equal((await settings(late)).position,"assis");
  await late.evaluate(()=>wellness.update({mode:"duo",position:"mixte"}));
  assert.equal((await settings(late)).position,"mixte");
  await hear(late,"par la voix");
  await hear(late,"sur écran");
  assert.equal((await settings(late)).position,undefined);
  await hear(late,"continuer");
  assert.equal(await current(late),"position");
  await hear(late,"debout");
  await hear(late,"continuer");
  await hear(late,"tai chi");
  await hear(late,"continuer");
  assert.equal(await current(late),"horaire");
  assert.equal(await box(late).getAttribute("data-question"),"jours");
  await hear(late,"mercredi et vendredi");
  await hear(late,"dix");
  assert.equal((await settings(late)).heure,"10:00");
  assert.equal((await settings(late)).jours,"35");
  await hear(late,"retour");
  assert.equal(await current(late),"jeux");
  assert.deepEqual((await settings(late)).jeux,["tai-chi"]);
  await hear(late,"continuer");
  await hear(late,"continuer");
  await hear(late,"demain");
  await hear(late,"2029-01-04");
  const emptyPeriod="Aucune séance sur ces dates. Prolongez un peu la période.";
  assert.equal(await box(late).getByRole("alert").textContent(),emptyPeriod);
  await hear(late,"2029-01-03");
  assert.equal(await box(late).getByRole("alert").textContent(),emptyPeriod);
  await hear(late,"aujourd’hui");
  await hear(late,"sans fin");
  assert.equal(await current(late),"dates");
  assert.equal((await settings(late)).debut,"2029-01-03");
  await late.clock.fastForward(31*60*1000);
  assert.equal((await settings(late)).debut,undefined);
  assert.equal(await box(late).getByRole("button",{name:/Aujourd’hui/}).count(),0);
  await hear(late,"2029-01-03");
  assert.match(await box(late).getByRole("alert").textContent(),/La première date possible est le/);
  await hear(late,"après-demain");
  await hear(late,"sans fin");
  await hear(late,"continuer");
  assert.equal(await current(late),"ok");
  assert.equal((await settings(late)).canal,"whatsapp");
  await hear(late,"modifier le mode de réception");
  await hear(late,"téléphone");
  assert.equal((await settings(late)).delai,"10");
  await hear(late,"réessayer 1 fois");
  await box(late).locator('[data-key="delai"][data-v="15"]').focus();
  await hear(late,"dix");
  assert.equal((await settings(late)).delai,"10");
  await hear(late,"continuer");
  assert.equal(await current(late),"ok");
  await hear(late,"valider mon programme");
  assert.ok(await late.locator(".practiceLinks a").count());
  await late.context().close();

  const brainScreens=[];
  for(const old of [true,false]){
    const page=await pageAt(390,old);
    await welcome(page);
    await selectName(page,"Jeux de mémoire").click();
    await page.frameLocator("#activities56").locator("#next").click();
    const brain=page.locator("#brain");
    const observations=[];
    for(const answer of ["voix","word_order","3","quotidien","10:00","2029-01-04","sans_fin","1"]){
      observations.push([await brain.getAttribute("data-screen"),await brain.locator("h2").textContent()]);
      const item=brain.locator('[data-v="'+answer+'"]');
      if(await item.count()&&await item.first().isVisible())await item.first().click();
      else if(answer==="word_order"){
        const voiceChoice=brain.locator('[data-v="reverse_digits"]');
        await voiceChoice.click();
      }else await brain.locator("input").fill(answer);
      await brain.locator("[data-next]").click();
    }
    observations.push([await brain.getAttribute("data-screen"),await brain.locator("h2").textContent()]);
    assert.equal((await page.evaluate(()=>brain.settings())).canal,"appel");
    brainScreens.push({observations,settings:await page.evaluate(()=>brain.settings())});
    await page.evaluate(()=>brain.update({jours:"5",debut:"2029-01-04",fin:"2029-01-04"}));
    assert.equal(await brain.getByRole("alert").textContent(),"Aucune séance sur ces dates. Prolongez la période.");
    await page.context().close();
  }
  assert.deepEqual(brainScreens[1],brainScreens[0]);

  const mixed=await pageAt(390);
  await pick(mixed,{withBrain:true});
  assert.deepEqual(await mixed.evaluate(()=>[...topicsChosen].sort()),[1,5]);
  assert.ok(await mixed.locator("#brain").isVisible());
  assert.equal(await mixed.locator("#speak").count(),1);
  await mixed.evaluate(()=>brain.update({
    mode:"voix",jeux:["reverse_digits"],niveau_voix:"3",jours:"quotidien",heure:"10:00",
    debut:"2029-01-03",fin:"sans_fin",canal:"whatsapp",
  }));
  await mixed.locator("#brain [data-next]").click();
  await box(mixed).waitFor();
  await walkthrough(mixed,{mode:"voix",channel:"whatsapp"});
  await proceed(mixed);
  await mixed.locator('#journey [data-contact="telephone"]').waitFor();
  assert.equal(await mixed.evaluate(()=>checkinInvite.active()),true);
  await mixed.context().close();

  assert.ok(!calls.includes("/api/public/wellness/confirm"));
  assert.deepEqual(errors,[]);
  console.log("Wellness browser checks passed. Screenshots: "+screenshots);
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
