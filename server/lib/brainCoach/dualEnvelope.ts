import nacl from "tweetnacl";
import { hkdfSync } from "node:crypto";
import { z } from "zod";

function roots(legacy:boolean) {
  const name=legacy?"BC_DUAL_LEGACY_KEY":"BC_DUAL_RECOVERY_KEY";
  const values=[process.env[name],...(process.env[name+"_PREVIOUS"]?.split(",")??[])];
  if(process.env.BC_DUAL_ATOMIC!=="true" || values.length>4 ||
    values.some(k=>!k || !/^[0-9a-f]{64}$/i.test(k)) ||
    new Set(values.map(k=>k?.toLowerCase())).size!==values.length)
    throw new Error("Dual recovery configuration unavailable");
  return values as string[];
}
function keys(owner:string,legacy=false){
  return roots(legacy).map(root=>{
    const seed=Buffer.from(root,"hex");
    const secret=legacy?seed:hkdfSync("sha256",seed,"vyva/v2/direct/dual/v3",owner,32);
    return nacl.box.keyPair.fromSecretKey(new Uint8Array(secret));
  });
}
export function dualPublicKeys(owner:string){
  const [publicKey,...previous]=keys(owner).map(k=>Buffer.from(k.publicKey).toString("base64"));
  return {publicKey,previous};
}
function open(owner:string,encoded:string,length:number,legacy:boolean){
  const bytes=Buffer.from(encoded,"base64");
  if(bytes.length!==length+72 || bytes.toString("base64")!==encoded) return null;
  for(const key of keys(owner,legacy)){
    const clear=nacl.box.open(bytes.subarray(56),bytes.subarray(32,56),bytes.subarray(0,32),key.secretKey);
    if(clear) return new TextDecoder().decode(clear);
  }
  return null;
}
export function matchLegacy(owner:string,input:unknown){
  const {resultId,selector}=z.strictObject({resultId:z.string().uuid(),selector:z.string().length(196)}).parse(input);
  const text=open(owner,selector,73,true);
  if(!text) throw new Error("Legacy key unavailable");
  return text===owner+":"+resultId;
}
const wire=z.strictObject({
  resultId:z.string().uuid(), sealed:z.string().length(780), legacy:z.literal(true).optional()
});
export function openDual(owner:string,input:unknown){
  const {resultId,sealed,legacy}=wire.parse(input);
  const clear=open(owner,sealed,512,legacy===true);
  if(!clear) return null;
  try {
    const row=JSON.parse(clear);
    return row.owner===owner && row.resultId===resultId && !("review" in row) ? row : null;
  } catch { return null; }
}
