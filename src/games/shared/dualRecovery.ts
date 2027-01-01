import { BRAIN_COACH_SESSION_FALLBACK_KEY } from "./brainCoachSessions";
import nacl from "tweetnacl";
import { apiFetch } from "@/lib/queryClient";

export const atomicDual = import.meta.env.VITE_DUAL_ATOMIC === "true";
export function hasDualReceiptId(value: unknown): boolean {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
// Seeded content uses PostgreSQL UUIDs with arbitrary version bits.
// Keep strict validation for players, attempts and saved session IDs.
export function hasDualContentId(value: unknown): boolean {
  return typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}
const prefix = "vyva:dual:pending:v2:";
const legacy = "vyva:dual:pending:v1:";
const memory = new Map<string,string>();
const fields = ["owner","resultId","sequenceId","tier","language","attempts","correct","hits",
  "misses","falseAlarms","points","accuracy","seconds","day","finished"] as const;

export class DualPending extends Error {
  constructor(public reason: "temporary" | "expired" | "pending") { super(reason); }
}

const v3="vyva:dual:pending:v3:";
const ttl=86400000;
const recipients=new Map<string,Uint8Array>();
function encode(b:Uint8Array){
  let value="";
  for(let i=0;i<b.length;i+=8192) value+=String.fromCharCode(...b.subarray(i,i+8192));
  return btoa(value);
}
const bytes=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const tag=(recipient:Uint8Array,id:string)=>encode(nacl.hash(new Uint8Array([...recipient,...new TextEncoder().encode(id)])).slice(0,16));

async function prepare(owner:string){
  const res=await apiFetch("/api/games/direct/dual/recovery-key",{signal:AbortSignal.timeout(12000)});
  if(!res.ok) throw new DualPending("pending");
  const data=await res.json();
  const key=bytes(data.publicKey);
  if(data.owner!==owner || key.length!==32 || !key.some(Boolean)) throw new DualPending("pending");
  recipients.set(owner,key);
  return [key,...(data.previous??[]).map(bytes)] as Uint8Array[];
}

function erase(key:string,value:string){
  if(memory.get(key)===value) memory.delete(key);
  for(const name of ["localStorage","sessionStorage"] as const){
    try {
      const storage=window[name];
      if(storage.getItem(key)===value) storage.removeItem(key);
    } catch { /* retry on next open */ }
  }
}

function encrypt(clear:Uint8Array,recipient:Uint8Array){
  const ephemeral=nacl.box.keyPair();
  const nonce=nacl.randomBytes(24);
  try {
    const cipher=nacl.box(clear,nonce,recipient,ephemeral.secretKey);
    return encode(new Uint8Array([...ephemeral.publicKey,...nonce,...cipher]));
  } finally { ephemeral.secretKey.fill(0); }
}

// Preserve existing diagnostic records in place. Never replay a diagnostic as a score.
function protectDiagnostics(owner:string,recipient:Uint8Array){
  let raw;
  try { raw=localStorage.getItem(BRAIN_COACH_SESSION_FALLBACK_KEY); }
  catch { return; }
  if(!raw) return;
  let rows;
  try { rows=JSON.parse(raw); } catch { return; }
  if(!Array.isArray(rows)) return;
  let changed=false;
  const protectedRows=rows.map(entry=>{
    if(entry?.activityType!=="dual_task_walk" || entry.userId!==owner) return entry;
    const clear=new TextEncoder().encode(JSON.stringify({kind:"diagnostic",entry}));
    changed=true;
    return {activityType:"dual_task_walk",protectedDiagnostic:encrypt(new Uint8Array(clear),recipient)};
  });
  if(changed){
    if(localStorage.getItem(BRAIN_COACH_SESSION_FALLBACK_KEY)!==raw) throw new DualPending("pending");
    localStorage.setItem(BRAIN_COACH_SESSION_FALLBACK_KEY,JSON.stringify(protectedRows));
  }
}

function seal(row:Record<string,unknown>,recipient:Uint8Array){
  const clear=JSON.stringify(row,[...fields]);
  if(clear.length>512 || /[^ -~]/.test(clear)) throw new DualPending("temporary");
  const id=String(row.resultId);
  const key=v3+id;
  const value=JSON.stringify({tag:tag(recipient,id),expires:Date.parse(String(row.finished))+ttl,
    sealed:encrypt(new Uint8Array(new TextEncoder().encode(clear.padEnd(512))),recipient)});
  try {
    localStorage.setItem(key,value);
    if(localStorage.getItem(key)===value) return {key,value};
  } catch { /* encrypted memory only */ }
  memory.set(key,value);
  return {key,value};
}

async function submit(owner:string,key:string,value:string,body:Record<string,unknown>){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),12000);
  try {
    const response=await apiFetch("/api/games/direct/dual/finish",{
      method:"POST",signal:controller.signal,body:JSON.stringify(body)
    });
    if(!response.ok) throw new Error();
    const result=await response.json();
    if(result.resultId!==body.resultId || result.state?.user_id!==owner || !hasDualReceiptId(result.id)) throw new Error();
    erase(key,value);
    return result.state;
  } catch { throw new DualPending(memory.has(key)?"temporary":"pending"); }
  finally {clearTimeout(timer);}
}

function collect(owner:string,accepted:Uint8Array[]){
  const recipient=accepted[0];
  const all=new Map(memory);
  for(const name of ["sessionStorage","localStorage"] as const){
    try {
      const store=window[name];
      for(const key of Object.keys(store)){
        if([prefix,legacy,v3].some(p=>key.startsWith(p))) all.set(key,store.getItem(key)??"");
      }
    } catch { /* storage disabled */ }
  }
  let expired=false;
  const pending=new Map<string,{key:string,value:string,expires:number,sealed:string}>();
  for(let [key,value] of all){
    try {
      let row=JSON.parse(value);
      if(!key.startsWith(v3)){
        if(!row || !hasDualReceiptId(row.owner) || !hasDualReceiptId(row.resultId) ||
           !hasDualContentId(row.sequenceId) || !Number.isFinite(Date.parse(row.finished)) ||
           !fields.every(k=>Object.hasOwn(row,k)) ||
           (key!==legacy+row.owner && key!==prefix+row.owner+":"+row.resultId)) throw Error();
        if(Date.parse(row.finished)+ttl<Date.now()){
          if(row.owner===owner) expired=true;
          erase(key,value);
          continue;
        }
        if(row.owner!==owner) continue;
        let migrated;
        try { migrated=seal(row,recipient); } catch { continue; }
        if(!memory.has(migrated.key)) erase(key,value);
        key=migrated.key;
        value=migrated.value;
        row=JSON.parse(value);
      }
      const id=key.slice(v3.length);
      if(!hasDualReceiptId(id) || !Number.isSafeInteger(row.expires) ||
        typeof row.sealed!=="string" || row.sealed.length!==780 || bytes(row.sealed).length!==584 ||
        typeof row.tag!=="string" || bytes(row.tag).length!==16 || Object.keys(row).length!==3) throw Error();
      const mine=accepted.some(pk=>row.tag===tag(pk,id));
      if(row.expires<Date.now()){
        erase(key,value);
        if(mine) expired=true;
      } else if(mine) pending.set(id,{key,value,expires:row.expires,sealed:row.sealed});
    } catch { erase(key,value); }
  }
  return {expired,pending:[...pending].sort((a,b)=>a[1].expires-b[1].expires)};
}

export async function recoverDual(owner:string,next?:Record<string,unknown>,review?:unknown){
  if(!atomicDual || !hasDualReceiptId(owner)) return;
  if(next){
    const recipient=recipients.get(owner);
    if(!recipient) throw new DualPending("temporary");
    const resultId=crypto.randomUUID();
    const row={...next,owner,resultId};
    // No asynchronous gap between final scoring and the encrypted durable write.
    const {key,value}=seal(row,recipient);
    return submit(owner,key,value,{...row,review});
  }
  const accepted=await prepare(owner);
  const recipient=accepted[0];
  const {pending,expired}=collect(owner,accepted);
  let failed;
  try { protectDiagnostics(owner,recipient); } catch { failed=new DualPending("pending"); }
  for(const [resultId,{key,value,sealed}] of pending){
    try { await submit(owner,key,value,{resultId,sealed}); }
    catch(error){ failed=error; }
  }
  try { await retryLegacy(owner); } catch(error){ failed=error; }
  if(failed) throw failed;
  if(expired) throw new DualPending("expired");
}


export const pendingWarnings = {
  en:["Keep this tab open. Storage is unavailable. Retry with the original account.","An older save could not be confirmed. Check your history before playing again."],
  es:["Mantén esta pestaña abierta. No hay almacenamiento disponible. Reintenta con la cuenta original.","No se pudo confirmar un resultado anterior. Revisa tu historial antes de jugar."],
  de:["Lass diesen Tab offen. Speicher ist nicht verfügbar. Versuche es mit dem ursprünglichen Konto erneut.","Ein älteres Ergebnis konnte nicht bestätigt werden. Prüfe deinen Verlauf vor dem nächsten Spiel."],
  fr:["Gardez cet onglet ouvert. Stockage indisponible. Réessayez avec le compte initial.","Un ancien résultat reste à confirmer. Vérifiez votre historique avant de rejouer."],
  it:["Tieni aperta questa scheda. Spazio non disponibile. Riprova con l’account originale.","Un risultato precedente non è confermato. Controlla la cronologia prima di giocare."],
  pt:["Mantenha esta aba aberta. Armazenamento indisponível. Tente com a conta original.","Não foi possível confirmar um resultado antigo. Verifique o histórico antes de jogar."],
};

export const pendingCopy = {
  en:["Your result has not been confirmed. Retry with the original account.","Retry save"],
  es:["Tu resultado sigue sin confirmarse. Vuelve a intentarlo con la cuenta original.","Reintentar"],
  de:["Dein Ergebnis wurde noch nicht bestätigt. Versuche es mit dem ursprünglichen Konto erneut.","Erneut versuchen"],
  fr:["Votre résultat reste à confirmer. Réessayez avec le compte initial.","Réessayer"],
  it:["Il risultato non è ancora confermato. Riprova con l’account originale.","Riprova"],
  pt:["O resultado ainda não foi confirmado. Tente novamente com a conta original.","Tentar novamente"],
};

const wrapped="vyva:dual:legacy:v4:";
const utf8=(text:string)=>new Uint8Array(new TextEncoder().encode(text));

// Wrap before auth and without a network request. The build carries a public key only.
export function protectLegacyDual(publicKey=import.meta.env.VITE_DUAL_LEGACY_PUBLIC_KEY){
  if(!atomicDual || location.pathname==="/shared-coach-frame") return;
  let recipient:Uint8Array;
  try {
    recipient=bytes(publicKey);
    if(recipient.length!==32 || !recipient.some(Boolean)) return;
  } catch { return; }
  for(const name of ["localStorage","sessionStorage"] as const){
    let store:Storage, entries:string[];
    try { store=window[name]; entries=Object.keys(store); } catch { continue; }
    for(const key of entries){
      if(![legacy,prefix,v3,wrapped,"vyva:dual:quarantine:"].some(p=>key.startsWith(p)) && key!==BRAIN_COACH_SESSION_FALLBACK_KEY) continue;
      try {
        const raw=store.getItem(key);
        if(!raw) continue;
        // Preserve malformed records in encrypted quarantine without replaying them.
        // Never reinterpret or rewrite an unparseable multi-activity cache.
        let row;
        try { row=JSON.parse(raw); } catch { row=null; }
        if(key.startsWith(legacy)||key.startsWith(prefix)){
          const id=row?.resultId;
          const owner=row?.owner;
          if(!hasDualReceiptId(owner)||!hasDualReceiptId(id)||!hasDualContentId(row?.sequenceId)||
             !fields.every(k=>Object.hasOwn(row,k))||!Number.isFinite(Date.parse(row.finished))||
             (key!==legacy+owner && key!==prefix+owner+":"+id)||
             JSON.stringify(row,[...fields]).length>512||/[^ -~]/.test(JSON.stringify(row,[...fields]))){
            const dest="vyva:dual:quarantine:"+crypto.randomUUID();
            const value=JSON.stringify({expires:Date.now()+ttl,sealed:encrypt(utf8(JSON.stringify({kind:"invalid",key,raw})),recipient)});
            store.setItem(dest,value);
            if(store.getItem(dest)===value) erase(key,raw);
            continue;
          }
        }
        if(!row) continue;
        if(key===BRAIN_COACH_SESSION_FALLBACK_KEY){
          if(!Array.isArray(row)) continue;
          let changed=false;
          const safe=row.map(entry=>{
            if(entry?.activityType!=="dual_task_walk" || (entry.protectedDiagnostic && Object.keys(entry).length===2)) return entry;
            changed=true;
            return {activityType:"dual_task_walk",protectedDiagnostic:encrypt(utf8(JSON.stringify({kind:"diagnostic",entry})),recipient)};
          });
          if(changed && store.getItem(key)===raw) store.setItem(key,JSON.stringify(safe));
          continue;
        }
        if(key.startsWith(wrapped)||key.startsWith(v3)||key.startsWith("vyva:dual:quarantine:")){
          if(Number.isSafeInteger(row.expires)&&row.expires<Date.now()) erase(key,raw);
          continue;
        }
        const {owner,resultId}=row;
        const expires=Date.parse(row.finished)+ttl;
        if(expires<Date.now()){erase(key,raw);continue;}
        const receipt=JSON.stringify(row,[...fields]);

        const value=JSON.stringify({expires,selector:encrypt(utf8(owner+":"+resultId),recipient),
          sealed:encrypt(utf8(receipt.padEnd(512)),recipient)});
        // Keep each source independent, including simultaneous browser tabs.
        const dest=wrapped+resultId+":"+crypto.randomUUID();
        for(const target of ["localStorage",name] as const){
          try {
            window[target].setItem(dest,value);
            if(window[target].getItem(dest)===value){erase(key,raw);break;}
          } catch { /* never delete the only unconfirmed copy */ }
        }
      } catch { /* isolate malformed or unavailable entries */ }
    }
  }
}

async function retryLegacy(owner:string){
  const entries=new Map<string,string>();
  for(const name of ["localStorage","sessionStorage"] as const){
    try {
      const storage=window[name];
      for(const key of Object.keys(storage)){
        if(key.startsWith(wrapped)) entries.set(key,storage.getItem(key)??"");
      }
    } catch { /* unavailable */ }
  }
  let failed=false;
  for(const [key,value] of entries){
    try {
      const resultId=key.slice(wrapped.length).split(":")[0];
      const {expires,selector,sealed}=JSON.parse(value);
      if(expires<Date.now()){erase(key,value);continue;}
      const response=await apiFetch("/api/games/direct/dual/legacy-owner",{
        method:"POST",body:JSON.stringify({resultId,selector}),signal:AbortSignal.timeout(12000)
      });
      if(!response.ok) throw Error();
      if((await response.json()).matches===true)
        await submit(owner,key,value,{resultId,sealed,legacy:true});
    } catch { failed=true; }
  }
  if(failed) throw new DualPending("pending");
}
