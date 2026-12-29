import {healthContactOptedOut} from "../../server/services/vyvaHealthInbound.js"
import {cronAllowed,runDue} from "../../server/lib/bouyguesMedication.mjs"
export const config={maxDuration:300}
export default async function handler(req:{method?:string,headers:{authorization?:string}},res:{status:(n:number)=>{json:(body:unknown)=>void}}){
 if(req.method!=="GET"||!cronAllowed(req.headers.authorization))return res.status(403).json({ok:false})
 try{return res.status(200).json({accepted:await runDue(healthContactOptedOut)})}
 catch{return res.status(503).json({ok:false})}
}