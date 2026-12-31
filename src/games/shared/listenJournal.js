import {apiFetch} from "@/lib/queryClient";
const base="vyva.lc.pending.v1.";
const encode=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)));
const decode=value=>Uint8Array.from(atob(value.replaceAll("-","+").replaceAll("_","/")),x=>x.charCodeAt(0));
const bytes=text=>new TextEncoder().encode(text);
async function request(data) {
  const response=await apiFetch("/api/games/listen-closely/recovery",{
    method:"POST",cache:"no-store",keepalive:true,signal:AbortSignal.timeout(10000),body:JSON.stringify(data)
  });
  if(!response.ok) throw Error("Confirmation unavailable");
  return response.json();
}
export async function openJournal(owner){
  const info=await request({action:"open"});
  if(info.owner!==owner || !info.scope || !info.key) throw Error("Account changed");
  const prefix=base+info.scope+".";
  const key=await crypto.subtle.importKey("raw",decode(info.key),"AES-GCM",false,["encrypt","decrypt"]);
  const send=async data=>{
    const receipt=await request(data);
    if(receipt.attempt!==data.attempt || !receipt.id || (!data.abandoned && receipt.state?.user_id!==owner))
      throw Error("Invalid confirmation");
    try{localStorage.removeItem(prefix+data.attempt);}catch{/* replay is safe */}
    return receipt.state;
  };
  async function commit(record){
    const data={...record,scope:info.scope};
    const name=prefix+data.attempt;
    let durable=false;
    try{
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const expires=Date.parse(data.played)+7*86400000;
      const sealed=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:bytes(name+expires)},key,bytes(JSON.stringify(data)));
      localStorage.setItem(name,JSON.stringify({iv:encode(iv),box:encode(sealed),expires}));
      durable=true;
    } catch { /* No plaintext fallback. Try the server before asking to keep the tab open. */ }
    try{return await send(data);}
    catch{throw Object.assign(Error("Save pending"),{volatileOnly:!durable});}
  }
  async function recover(){
    const queue=[];
    for(const name of Object.keys(localStorage).filter(n=>n.startsWith(base))){
      const raw=localStorage.getItem(name);
      if(!raw)continue;
      let item;
      try{item=JSON.parse(raw);}catch{if(name.startsWith(prefix))throw Error("Invalid pending save");continue;}
      if(item?.expires<Date.now()){localStorage.removeItem(name);continue;}
      if(!name.startsWith(prefix))continue;
      const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:decode(item.iv),additionalData:bytes(name+item.expires)},key,decode(item.box));
      const data=JSON.parse(new TextDecoder().decode(plain));
      if(data.scope!==info.scope || prefix+data.attempt!==name)throw Error("Wrong account");
      queue.push(data);
    }
    for(const a of queue.sort((a,b)=>a.played.localeCompare(b.played))) await send(a);
  }
  return {commit,recover};
}
