import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/queryClient";
import { getToken } from "@/lib/auth";

const copy:Record<string,string[]> = {
 en:["Link a confirmed service","Wizard code","This service is for me and only I use this number. Link it to my profile.","Link","Send this exact message in the same VYVA WhatsApp chat within 5 minutes, then check the link.","Check link","Linked","No link verified. Check your confirmation and code.","Companion"],
 fr:["Associer un service confirmé","Code de l’assistant","Ce service est pour moi et je suis la seule personne à utiliser ce numéro. Associer à mon profil.","Associer","Envoyez ce message exact dans la même discussion WhatsApp VYVA sous 5 minutes puis vérifiez.","Vérifier","Associé","Lien non vérifié. Vérifiez la confirmation et le code.","Compagnon"],
 es:["Vincular un servicio confirmado","Código del asistente","El servicio es para mí y solo yo uso este número. Vincular a mi perfil.","Vincular","Envía este mensaje exacto en el mismo chat de WhatsApp de VYVA en 5 minutos y comprueba el vínculo.","Comprobar","Vinculado","Vínculo sin verificar. Comprueba la confirmación y el código.","Compañía"],
 de:["Bestätigten Dienst verknüpfen","Assistentencode","Der Dienst ist für mich und nur ich nutze diese Nummer. Mit meinem Profil verknüpfen.","Verknüpfen","Diese Nachricht innerhalb von 5 Minuten im selben VYVA WhatsApp-Chat senden und dann prüfen.","Prüfen","Verknüpft","Nicht verifiziert. Bestätigung und Code prüfen.","Begleitung"],
 pt:["Associar serviço confirmado","Código do assistente","O serviço é para mim e só eu uso este número. Associar ao meu perfil.","Associar","Envie esta mensagem exata na mesma conversa do WhatsApp da VYVA em 5 minutos e verifique.","Verificar","Associado","Ligação por verificar. Confira a confirmação e o código.","Companhia"]
};
export function LinkService({id,language}:{id:string;language:string}){
 const t=copy[language.slice(0,2)]??copy.en;
 const [service,setService]=useState("brain");
 const [message,setMessage]=useState("");
 const [status,setStatus]=useState("");
 const [expires,setExpires]=useState(0);
 useEffect(()=>{
   if(!message || !expires)return;
   const timer=window.setTimeout(()=>{
     setMessage("");setStatus(t[7]);
   },Math.max(0,expires-Date.now()));
   return ()=>window.clearTimeout(timer);
 },[message,expires,t]);
 const [busy,setBusy]=useState(false);
 const form=useRef<HTMLFormElement>(null);
 async function send(action:"status"|"begin"){
   if(!form.current || busy)return;
   const token=getToken();
   const data=new FormData(form.current);
   setBusy(true);
   try{
     const response=await apiFetch("/api/account/service-link",{method:"POST",
       headers:{"X-VYVA-Profile":id,"Content-Type":"application/json"},cache:"no-store",redirect:"error",
       signal:AbortSignal.timeout(12000),
       body:JSON.stringify({action,service,...(action==="begin"?{code:String(data.get("code")).trim(),self:data.has("self")}:{})})});
     const result=response.ok?await response.json():{};
     if(token!==getToken() || !form.current)return;
     if(result.state==="waiting"){
       setExpires(result.expires);setMessage(result.message);setStatus("");form.current.reset();
     }else if(result.state==="linked"){
       setExpires(0);setMessage("");setStatus(t[6]);form.current.reset();
     }else setStatus(t[7]);
   }catch{setStatus(t[7])}finally{setBusy(false)}
 }
 const linked=status===t[6];
 const control={display:"block",boxSizing:"border-box" as const,width:"100%",font:"inherit",padding:"0.65rem",margin:"0.5rem 0",minHeight:46,border:"1px solid #d6c4f5",borderRadius:12,background:"white",color:"#432363"};
 return <details style={{padding:"0.85rem",margin:"0 auto 1rem",width:"calc(100% - 2rem)",maxWidth:600,boxSizing:"border-box",background:"#faf7ff",borderRadius:16,color:"#321e4b",font:"1.1rem/1.5 system-ui, sans-serif",overflow:"auto"}}>
  <summary style={{fontWeight:650,color:"#6526aa",cursor:"pointer"}}>{t[0]}</summary>
  <select style={control} aria-label={t[0]} disabled={busy} value={service} onChange={e=>{setService(e.target.value);setMessage("");setStatus("");form.current?.reset()}}>
    <option value="brain">Brain Coach</option><option value="wellness">Wellness Coach</option>
    <option value="checkin">{t[8]}</option><option value="med">Med Manager</option>
  </select>
  <form ref={form} autoComplete="off" onSubmit={e=>{e.preventDefault();void send("begin")}}>
   {!message && !linked && <fieldset disabled={busy} style={{display:"grid",gap:"0.5rem",border:0,padding:0,margin:0,minWidth:0}}>
    <label>{t[1]} <input required name="code" type="password" spellCheck={false} autoCapitalize="none" style={control} autoComplete="off" maxLength={24} minLength={24}/></label>
    <label><input required type="checkbox" style={{width:21,height:21,verticalAlign:"middle",accentColor:"#6526aa"}} name="self"/> {t[2]}</label>
    <button type="submit" style={{...control,background:"#6526aa",color:"white",cursor:"pointer",fontWeight:650}}>{t[3]}</button>
   </fieldset>}
  </form>
  {message && <p>{t[4]} <code style={{userSelect:"all",overflowWrap:"anywhere"}}>{message}</code></p>}
  {!linked && <button type="button" style={{...control,cursor:"pointer"}} disabled={busy} onClick={()=>void send("status")}>{t[5]}</button>}
  <p role="status" style={{margin:0,fontWeight:650,color:linked?"#17624a":"#663e00"}}>{status}</p>
 </details>
}
