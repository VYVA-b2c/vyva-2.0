import {runMed} from "../../server/routes/publicMed.mjs";
import {runWellness} from "../../server/routes/publicWellness.mjs";
import {runBrain} from '../../server/routes/publicBrain.mjs';
import {runCheckins} from "../../server/routes/publicCheckin.js";
import {runAppointment} from "../../server/routes/privateAppointment.js";
export default async function handler(req:{method?:string;headers:Record<string,unknown>},res:{status:(n:number)=>{end:()=>void}}){
  if(req.method!=="GET" || !process.env.CRON_SECRET || req.headers.authorization!=="Bearer "+process.env.CRON_SECRET)
    return res.status(401).end();
  try{await Promise.all([runAppointment(),runCheckins(),runBrain(),runWellness(),runMed()]);return res.status(204).end()}
  catch{return res.status(503).end()}
}
