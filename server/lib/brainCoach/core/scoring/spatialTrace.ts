import {asObject,unscoreable,type ActivityScorer} from "./types.js";
import {numberLocale} from "../../../../../shared/numberMemoryTouch.js";

import {spatialStudySeconds} from "../../../../../shared/spatialStudy.js";

// Scored only against a server-pinned spatial bank item.
type Cell={row:number;col:number};
const same=(a:Cell,b:Cell)=>a.row===b.row && a.col===b.col;
export function validSpatialMap(p:Record<string,unknown>,language:string,level:number) {
  const {grid_rows:h,grid_cols:w,route_nodes:path,step_count:n,memorise_seconds:seconds,
    difficulty_tier:tier,blocked_cells:blocked,landmark_cells:marks}=p;
  if(!numberLocale(language) || p.language!==language || typeof tier!=="number" ||
    !Number.isInteger(tier) || tier<1 || tier>10 || Math.ceil(tier/2)!==level ||
    typeof seconds!=="number" || !Number.isInteger(seconds) || seconds!==spatialStudySeconds(h,w) ||
    typeof w!=="number" || typeof h!=="number" || !Number.isSafeInteger(w) || !Number.isSafeInteger(h) ||
    w<1 || h<1 || !Array.isArray(path) || path.length!==n || path.length<3 ||
    !Array.isArray(blocked) || !Array.isArray(marks)) return false;
  const inside=(c:Cell)=>!!c && Number.isInteger(c.row) && Number.isInteger(c.col) &&
    c.row>=0 && c.col>=0 && c.row<h && c.col<w;
  const free=(c:Cell)=>inside(c) && !blocked.some(b=>same(c,b));
  return blocked.every(inside) && marks.every(free) && walk(path,free);
}
function walk(path:Cell[],free:(cell:Cell)=>boolean){
  return path.every((c,i)=>free(c) && Object.keys(c).length===2 &&
    (!i || Math.abs(c.row-path[i-1].row)+Math.abs(c.col-path[i-1].col)===1));
}
export const spatialTrace:ActivityScorer=({payload:p,language},raw)=>{
  const trace=asObject(raw), path=trace?.path;
  const invalid=()=>unscoreable("Invalid spatial trace");
  if(!validSpatialMap(p,language,Math.ceil(Number(p.difficulty_tier)/2)) ||
     !trace || Object.keys(trace).length!==1 || !Array.isArray(path) || path.length<3) return invalid();
  const route=p.route_nodes as Cell[], blocked=p.blocked_cells as Cell[];
  if(!walk(path,c=>!!c && Number.isInteger(c.row) && Number.isInteger(c.col) &&
    c.row>=0 && c.col>=0 && c.row<Number(p.grid_rows) && c.col<Number(p.grid_cols) &&
    !blocked.some(b=>same(c,b)))) return invalid();
  // V2 compares positions up to the shorter path. Only server-independent accuracy is portable.
  const correct=route.filter((cell,i)=>path[i] && same(cell,path[i])).length;
  return {accuracyPct:Number((correct/route.length*100).toFixed(2)),score:null};
};
