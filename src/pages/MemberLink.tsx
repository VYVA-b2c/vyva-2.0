import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";

export default function MemberLink(){
  const {user,token,isLoading}=useAuth();
  const [organisation,setOrganisation]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [done,setDone]=useState(false);
  const ticket=location.hash.slice(1);
  if(done)return <main><h1>VYVA app connected</h1><p>You can close this page.</p></main>;
  if(!/^eil_[a-f0-9]{32}\.[A-Za-z0-9_-]{43}$/.test(ticket))return <main>Open your private app link again.</main>;
  if(isLoading)return <main>Checking sign-in…</main>;
  if(!user)return <main><h1>Sign in to VYVA</h1><p>Sign in with the account registered with your care team, then reopen the private link.</p><a href="/login">Sign in</a></main>;
  async function submit(){
    setBusy(true);
    setMessage("");
    try {
      const result=await fetch("/api/health/scheduled-checkins/member-link",{
        method:"POST",cache:"no-store",redirect:"error",headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
        body:JSON.stringify({ticket,action:organisation?"approve":"preview"})
      });
      if(!result.ok)throw new Error();
      const data=await result.json();
      if(organisation && data.verified===true){
        history.replaceState(null,"",location.pathname);
        setDone(true);
      }else if(!organisation && data.organisation)setOrganisation(data.organisation);
      else throw new Error();
    }catch{setMessage("Check the signed-in account and ask your care team whether this link is still valid.");}
    finally{setBusy(false);}
  }
  return <main style={{maxWidth:480,margin:"4rem auto",padding:"1.5rem"}}>
    <h1>Connect your VYVA app</h1>
    <p>Signed in as {user.email}</p>
    {organisation ? <p>Connect this account to your profile at <strong>{organisation}</strong> for scheduled activities? This does not grant permission for calls or messages.</p> : <p>Review the organisation before connecting your account.</p>}
    <button type="button" disabled={busy} onClick={submit}>{organisation?"Connect my account":"Review connection"}</button>
    <p role="status">{message}</p>
  </main>;
}
