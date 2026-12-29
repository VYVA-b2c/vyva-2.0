import ScheduledBrain from './ScheduledBrain';
import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { Navigate } from "react-router-dom";

export default function ScheduledTouch(){
  const ticket=location.hash.slice(1);
  if(/^bc0311ff22aa[a-f0-9]{52}$/.test(ticket))return <ScheduledBrain ticket={ticket}/>;
  return /^bc0200aa11ff[a-f0-9]{52}$/.test(ticket)
    ? <DirectActivity ticket={ticket}/> : <LinkedActivity/>;
}

function DirectActivity({ticket}:{ticket:string}){
  useEffect(()=>{
    location.replace("https://console.vyva.life/member/brain-coach#"+ticket);
  },[ticket]);
  return <main>Opening Brain Coach…</main>;
}

function LinkedActivity(){
  const {user,token,isLoading}=useAuth();
  const ticket=location.hash.slice(1);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  if(!/^[a-f0-9]{64}$/.test(ticket))return <main>Open the activity from your WhatsApp reminder.</main>;
  if(isLoading)return <main>Opening Brain Coach…</main>;
  if(!user)return <Navigate replace to="/login" state={{from:"/brain-coach/scheduled#"+ticket}} />;
  async function open(){
    setBusy(true);
    setFailed(false);
    try {
      const r=await fetch("/api/health/scheduled-checkins/brain-coach",{
        method:"POST",redirect:"error",cache:"no-store",
        headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
        body:JSON.stringify({ticket})
      });
      if(!r.ok)throw new Error();
      const {proof,expires}=await r.json();
      if(!/^[a-f0-9]{64}$/.test(proof)||!Number.isSafeInteger(expires))throw new Error();
      location.replace("https://console.vyva.life/member/brain-coach#"+ticket+"."+expires+"."+proof);
    } catch {setFailed(true);setBusy(false);}
  }
  return <main className="mx-auto max-w-lg p-6">
    <h1 className="text-2xl font-semibold">Brain Coach</h1>
    <p className="my-4">Your scheduled Touch activity</p>
    <button className="rounded-xl bg-primary px-6 py-3 text-primary-foreground" disabled={busy} onClick={open}>
      {busy?"Opening…":"Continue to activity"}
    </button>
    {failed&&<p role="alert">This activity could not be opened. Please try again or contact your team.</p>}
  </main>;
}
