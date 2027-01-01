import { LinkService } from "./LinkService";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/i18n";
import { apiFetch } from "@/lib/queryClient";
import { getToken } from "@/lib/auth";

const wizard = "https://vyva-demo.mokadigital.chatgpt.site";
const endpoint = "/api/profile/companion";
const medEndpoint = "/api/profile/med";
const medPrompts: Record<string,string> = {
  en:"Request a Med Manager confirmation on WhatsApp using your subscription for",
  fr:"Demander une confirmation Med Manager sur WhatsApp avec votre abonnement au",
  es:"¿Solicitar una confirmación de Med Manager por WhatsApp con tu suscripción para",
  de:"Mit Ihrem Abo eine Med Manager-Bestätigung per WhatsApp anfordern für",
  pt:"Pedir uma confirmação do Med Manager pelo WhatsApp com a sua subscrição para",
};
const labels: Record<string, string[]> = {
  en: ["Back", "My activities", "Please reopen activities from your profile."],
  fr: ["Retour", "Mes activités", "Rouvrez les activités depuis votre profil."],
  es: ["Volver", "Mis actividades", "Vuelve a abrir las actividades desde tu perfil."],
  de: ["Zurück", "Meine Aktivitäten", "Bitte öffnen Sie die Aktivitäten erneut über Ihr Profil."],
  pt: ["Voltar", "As minhas atividades", "Volte a abrir as atividades a partir do seu perfil."],
};

export default function AccountActivities() {
  const { user } = useAuth();
  const { language } = useLanguage();
  const [back, title, error] = labels[language.slice(0,2)] ?? labels.en;
  const id = user?.activeProfileRole === "elder" && !user.needsProfileSelection ? user.activeProfileId : null;
  return <ActivityFrame language={language} key={JSON.stringify([user?.id, id])} id={id} labels={[back, title, error]} />;
}

function ActivityFrame({id, labels, language}: {language:string; id: string | null; labels: string[]}) {
  const [back, title, error] = labels;
  const frame = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState("loading");
  useEffect(() => {
    const token = getToken();
    if (!id || window.top !== window) { setStatus("error"); return; }
    const controller = new AbortController();
    const headers = {"X-VYVA-Profile": id};
    let medRevision = "", lastFour = "", medBusy = false, medPreview = false, needsPhone = false;
    let logging = false;
    let confirming = false, connected = false, saving = false, revision = "";
    const fail = () => {
      if (frame.current) frame.current.style.visibility = "hidden";
      controller.abort();
      setStatus("error");
    };
    let timer = window.setTimeout(fail, 20000);
    let checking = false;
    function checkSession() {
      if (getToken() !== token) return fail();
      if (!revision || saving || checking || controller.signal.aborted || document.hidden) return;
      checking = true;
      const deadline = window.setTimeout(fail, 10000);
      const previous = revision;
      void apiFetch(endpoint, {headers, cache:"no-store", redirect:"error", signal:controller.signal})
        .then(async response => {
          if (!response.ok) return fail();
          const current = await response.json();
          if (!saving && previous === revision && current.revision !== revision) fail();
        }).catch(() => { if (!controller.signal.aborted) fail(); })
        .finally(() => { window.clearTimeout(deadline); checking = false; });
    }
    async function receive(event: MessageEvent) {
      if (event.origin !== wizard || !frame.current || event.source !== frame.current.contentWindow ||
          controller.signal.aborted) return;
      if (getToken() !== token) return fail();
      const child = frame.current.contentWindow;
      if (!child) return;
      try {
        if (event.data?.type === "activities:ready") {
          if (connected) return fail();
          connected = true;
          const response = await apiFetch(endpoint, {headers, cache:"no-store", redirect:"error", signal:controller.signal});
          if (!response.ok) return fail();
          const {revision: version, topics, completed, nickname, phone, language} = await response.json();
          if (controller.signal.aborted || getToken() !== token || !version) return;
          // Keep the subscription binding in the authenticated parent.
          try {
            const access=await apiFetch(medEndpoint,{headers,cache:"no-store",redirect:"error",
              signal:AbortSignal.any([controller.signal,AbortSignal.timeout(5000)])});
            if (access.ok) {
              const med=await access.json();
              medPreview=med.deliveryEnabled===false;
              needsPhone=med.needsPhone===true;
              if (med.deliveryEnabled===true && /^[0-9a-f]{64}$/.test(med.revision) && /^\d{4}$/.test(med.lastFour)) {
                medRevision=med.revision;
                lastFour=med.lastFour;
              }
            }
          } catch { /* Optional feature. Keep the existing interests flow available. */ }
          if (controller.signal.aborted || getToken()!==token) return;
          revision = version;
          child.postMessage({type:"activities:load", topics, completed, nickname, phone, language, medLog:true, ...(medPreview ? {medPreview:true,needsPhone} : lastFour ? {medLastFour:lastFour} : {})}, wizard);
        } else if (event.data?.type === "activities:loaded" && revision) {
          window.clearTimeout(timer);
          setStatus("ready");
        } else if (event.data?.type==="activities:log" && revision && !logging && !document.hidden) {
          const {requestId,kind,name,quantity,note,at,slot}=event.data;
          if(!/^[a-f0-9-]{36}$/.test(requestId)||typeof name!=="string"||!name.trim()||
             !["taken","missed","stock","symptom"].includes(kind))return;
          const report=(result:string)=>child.postMessage({type:"activities:logResult",requestId,result},wizard);
          const active=()=>!document.hidden&&!controller.signal.aborted&&getToken()===token&&frame.current?.contentWindow===child;
          logging=true;
          try {
            const url=medEndpoint+"/log";
            const response=await apiFetch(url,{headers,cache:"no-store",redirect:"error",signal:controller.signal});
            if(!response.ok)return report("error");
            type Entry={id:string;name:string;dosage:string|null;revision:string;times:string[]|null;unit:string|null};
            const data:{items:Entry[]}=await response.json();
            const matches=data.items.filter(row=>row.name.trim().toLowerCase()===name.trim().toLowerCase());
            if(matches.length!==1)return report("match");
            const row=matches[0];
            const index=["en","fr","es","de","pt"].indexOf(language.slice(0,2));
            const words=[
              ["Save to my account?","Taken","Missed","Stock","Symptom draft"],
              ["Enregistrer dans mon compte ?","Pris","Oublié","Stock","Brouillon de symptôme"],
              ["¿Guardar en mi cuenta?","Tomada","Omitida","Existencias","Borrador de síntoma"],
              ["Im Konto speichern?","Eingenommen","Verpasst","Vorrat","Symptomentwurf"],
              ["Guardar na minha conta?","Tomada","Esquecida","Stock","Rascunho de sintoma"]
            ][Math.max(index,0)];
            let detail="";
            if(kind==="stock"){
              if(!row.unit||!Number.isInteger(quantity)||quantity<0||quantity>99999)return report("match");
              detail=words[3]+" · "+quantity+" "+row.unit;
            }else if(kind==="symptom"){
              if(typeof note!=="string"||!note.trim()||note.length>320||/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(note))return report("error");
              detail=words[4]+" · "+note;
            }else{
              if(typeof slot!=="string"||!row.times?.includes(slot)||!at)return report("match");
              detail=words[kind==="taken"?1:2]+" · "+slot;
            }
            if(at){
              if(typeof at!=="string"||!Number.isFinite(Date.parse(at))||Date.parse(at)>Date.now())return report("error");
              detail+=" · "+new Date(at).toLocaleString(language);
            }
            if(!active()||!window.confirm([words[0],row.name,row.dosage,detail].filter(Boolean).join("\n"))||!active())return report("cancel");
            const saved=await apiFetch(url,{method:"POST",headers:{...headers,"Content-Type":"application/json"},
              signal:controller.signal,redirect:"error",body:JSON.stringify({requestId,kind,id:row.id,revision:row.revision,
                confirmed:true,...(kind==="stock"?{quantity}:kind==="symptom"?{note,at}:{slot,at})})});
            if(active())report(saved.status===201?"saved":saved.status===409?"conflict":"error");
          } catch { if(active())report("error"); }
          finally {logging=false}
        } else if (event.data?.type === "activities:med" && revision && !medPreview && medRevision && !medBusy) {
          const {times,days,start,interval,timeZone,language,requestId,medicines} = event.data;
          const entries:unknown[]|null=Array.isArray(medicines)?medicines:null;
          if (medicines!==undefined && (!entries || !entries.length || entries.length>12 ||
              entries.some(row=>!row || typeof row!=="object" || !("times" in row) ||
                !Array.isArray(row.times) || !row.times.length || row.times.length>6))) return;
          const slots=entries ? [...new Set(entries.flatMap(row=>(row as {times:string[]}).times))].sort() : times;
          if (typeof requestId !== "string" || typeof language !== "string" ||
              !Object.hasOwn(medPrompts, language) || !Array.isArray(slots) ||
              slots.length<1 || slots.length>(entries?6:4) || !slots.every(t=>typeof t==="string" && /^\d\d:\d\d$/.test(t)) ||
              typeof timeZone !== "string" || !/^[A-Za-z_+\-/0-9]{1,80}$/.test(timeZone)) return;
          const report = (result:string) => child.postMessage({type:"activities:medResult",requestId,result},wizard);
          if (!window.confirm(medPrompts[language]+" •••• "+lastFour+"?\n"+slots.join(", ")+" ("+timeZone+")")) {
            report("cancelled");
            return;
          }
          medBusy=true;
          try {
            const response=await apiFetch("/api/account/activities/med/confirm",{method:"POST",headers,redirect:"error",
              signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]),
              body:JSON.stringify({revision:medRevision,...(entries?{medicines:entries}:{times,days,start,interval}),timeZone,language,consent:true})});
            const accepted=response.status===202 && (await response.json()).status==="pending";
            if (!controller.signal.aborted && getToken()===token) report(accepted?"pending":"error");
          } catch {
            if (!controller.signal.aborted) report("error");
          } finally { medBusy=false; }
        } else if (event.data?.type === "activities:confirm" && revision && !confirming) {
          const {activity, requestId, payload} = event.data;
          if (!["checkin","brain","wellness"].includes(activity) ||
              typeof requestId !== "string" || requestId.length > 64 || payload?.consent !== true) return;
          confirming = true;
          try {
            const response = await apiFetch("/api/account/activities/"+activity+"/confirm", {
              method:"POST", headers, redirect:"error", signal:controller.signal, body:JSON.stringify(payload)
            });
            const pending = response.status === 202 && (await response.json()).status === "pending";
            if (!controller.signal.aborted && getToken() === token)
              child.postMessage({type:"activities:confirmed",requestId,status:response.status,pending},wizard);
          } finally { confirming = false; }
        } else if (event.data?.type === "activities:save" && revision && !saving) {
          saving = true;
          timer = window.setTimeout(fail, 15000);
          const response = await apiFetch(endpoint, {method:"PATCH", redirect:"error", headers, signal:controller.signal,
            body: JSON.stringify({revision, topics:event.data.topics})});
          if (!response.ok) return fail();
          const result = await response.json();
          if (controller.signal.aborted || getToken() !== token) return;
          window.clearTimeout(timer);
          revision = result.revision;
          child.postMessage({type:"activities:saved", topics:result.topics}, wizard);
          saving = false;
        }
      } catch {
        if (!controller.signal.aborted) fail();
      }
    }
    // Recheck even if the same tab keeps focus. Writes always recheck in SQL.
    const recheck = window.setInterval(checkSession, 30000);
    window.addEventListener("message", receive);
    document.addEventListener("visibilitychange", checkSession);
    window.addEventListener("storage", checkSession);
    window.addEventListener("focus", checkSession);
    window.addEventListener("pagehide", fail);
    if (frame.current) frame.current.src = wizard + "/#account-activities";
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearInterval(recheck);
      document.removeEventListener("visibilitychange", checkSession);
      window.removeEventListener("message", receive);
      window.removeEventListener("storage", checkSession);
      window.removeEventListener("focus", checkSession);
      window.removeEventListener("pagehide", fail);
    };
  }, [id,language]);
  return <main style={{display:"flex", flexDirection:"column", height:"100dvh"}}>
    <Link style={{padding:"1rem", color:"#6022ad"}} to="/settings/scheduled-support">← {back}</Link>
    {id && import.meta.env?.VITE_B2C_SERVICE_LINKS === "true" && <LinkService key={id+"-"+language} id={id} language={language}/>}
    {status !== "ready" && <p role="status">{status === "error" ? error : title + "…"}</p>}
    {status !== "error" && id && <iframe key={id} ref={frame} title={title} referrerPolicy="no-referrer" allow="microphone 'none'; camera 'none'"
      style={{flex:1, width:"100%", border:0, visibility: status === "ready" ? "visible" : "hidden"}} />}
  </main>;
}
